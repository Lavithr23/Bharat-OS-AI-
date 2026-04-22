import { useState, useRef, useEffect } from 'react';
import { motion, AnimatePresence } from 'motion/react';
import { 
  Mic, 
  MicOff, 
  Send, 
  Volume2, 
  VolumeX,
  Languages, 
  Command, 
  Cpu, 
  Wifi, 
  Battery,
  History,
  Settings as SettingsIcon,
  Search,
  CirclePause,
  Play,
  Square,
  User as UserIcon,
  LogOut,
  Ghost,
  ShieldCheck,
  Mail,
  Lock,
  Loader2,
  Trash2
} from 'lucide-react';
import ReactMarkdown from 'react-markdown';
import remarkMath from 'remark-math';
import rehypeKatex from 'rehype-katex';
import 'katex/dist/katex.min.css';
import { Message, Language, LANGUAGES, Voice, VOICES } from './types';
import { chatWithGemini, generateSpeech } from './lib/gemini';
import { auth, db } from './lib/firebase';
import { 
  onAuthStateChanged, 
  signInWithEmailAndPassword, 
  createUserWithEmailAndPassword, 
  signOut,
  User 
} from 'firebase/auth';
import { 
  collection, 
  addDoc, 
  query, 
  where, 
  getDocs, 
  serverTimestamp, 
  orderBy,
  deleteDoc,
  doc
} from 'firebase/firestore';

export default function App() {
  const [user, setUser] = useState<User | null>(null);
  const [authMode, setAuthMode] = useState<'login' | 'signup' | null>(null);
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [authError, setAuthError] = useState('');
  const [isAuthenticating, setIsAuthenticating] = useState(false);

  const [messages, setMessages] = useState<Message[]>([
    { id: '1', role: 'model', content: "Namaste! I am Bharat-OS AI. How can I assist you today?" }
  ]);
  const [input, setInput] = useState('');
  const [language, setLanguage] = useState<Language>('en');
  const [voice, setVoice] = useState<Voice>('Kore');
  const [isListening, setIsListening] = useState(false);
  const [isProcessing, setIsProcessing] = useState(false);
  const [isSpeaking, setIsSpeaking] = useState(false);
  const [isVoiceLoading, setIsVoiceLoading] = useState(false);
  const [isPaused, setIsPaused] = useState(false);
  const [currentTime, setCurrentTime] = useState(new Date());
  const [showVoiceSettings, setShowVoiceSettings] = useState(false);
  const [isTempChat, setIsTempChat] = useState(false);
  const [showHistory, setShowHistory] = useState(false);
  const [historySessions, setHistorySessions] = useState<any[]>([]);
  const [currentSessionId, setCurrentSessionId] = useState<string | null>(null);
  const [deviceType, setDeviceType] = useState<'mobile' | 'tablet' | 'desktop'>('desktop');
  
  const chatEndRef = useRef<HTMLDivElement>(null);
  const audioContext = useRef<AudioContext | null>(null);

  useEffect(() => {
    const handleResize = () => {
      if (window.innerWidth < 768) setDeviceType('mobile');
      else if (window.innerWidth < 1024) setDeviceType('tablet');
      else setDeviceType('desktop');
    };
    handleResize();
    window.addEventListener('resize', handleResize);
    return () => window.removeEventListener('resize', handleResize);
  }, []);
  const sourceNode = useRef<AudioBufferSourceNode | null>(null);
  const abortController = useRef<AbortController | null>(null);

  useEffect(() => {
    const unsubscribe = onAuthStateChanged(auth, (currUser) => {
      setUser(currUser);
      if (currUser) {
        setAuthMode(null);
        loadHistory(currUser.uid);
      }
    });
    return () => unsubscribe();
  }, []);

  const loadHistory = async (userId: string) => {
    try {
      const q = query(
        collection(db, 'users', userId, 'sessions'),
        where('isTemporary', '==', false),
        orderBy('createdAt', 'desc')
      );
      const querySnapshot = await getDocs(q);
      const sessions = querySnapshot.docs.map(doc => ({ id: doc.id, ...doc.data() }));
      setHistorySessions(sessions);
    } catch (e) {
      console.error("History load error:", e);
    }
  };

  const startNewChat = (temp = false) => {
    setIsTempChat(temp);
    setCurrentSessionId(null);
    setMessages([{ id: '1', role: 'model', content: temp ? "Shadow Mode enabled. This conversation will not be saved." : "Namaste! I am Bharat-OS AI. How can I assist you today?" }]);
    setShowHistory(false);
  };

  const scrollToBottom = () => {
    chatEndRef.current?.scrollIntoView({ behavior: 'smooth' });
  };

  useEffect(() => {
    scrollToBottom();
  }, [messages]);

  // Speech Recognition Setup
  const startListening = () => {
    if (!('webkitSpeechRecognition' in window)) {
      alert('Speech recognition is not supported in this browser.');
      return;
    }

    const SpeechRecognition = (window as any).webkitSpeechRecognition;
    const recognition = new SpeechRecognition();
    recognition.lang = language === 'kn' ? 'kn-IN' : language === 'hi' ? 'hi-IN' : 'en-IN';
    recognition.continuous = false;
    recognition.interimResults = false;

    recognition.onstart = () => setIsListening(true);
    recognition.onend = () => setIsListening(false);
    recognition.onresult = (event: any) => {
      const transcript = event.results[0][0].transcript;
      setInput(transcript);
      handleSend(transcript);
    };

    recognition.start();
  };

  const stopResponse = () => {
    if (abortController.current) {
      abortController.current.abort();
      abortController.current = null;
    }
    setIsProcessing(false);
  };

  const handleSend = async (text: string = input) => {
    if (!text.trim() || isProcessing) return;

    if (!user && !isTempChat) {
      setAuthMode('login');
      return;
    }

    if (abortController.current) {
      abortController.current.abort();
    }
    abortController.current = new AbortController();

    const userMsgId = Date.now().toString();
    const userMessage: Message = { id: userMsgId, role: 'user', content: text };
    
    // Create session if first message and not temp
    let sessionId = currentSessionId;
    if (!sessionId && !isTempChat && user) {
      try {
        const docRef = await addDoc(collection(db, 'users', user.uid, 'sessions'), {
          title: text.slice(0, 30) + '...',
          userId: user.uid,
          createdAt: serverTimestamp(),
          isTemporary: false
        });
        sessionId = docRef.id;
        setCurrentSessionId(sessionId);
        loadHistory(user.uid);
      } catch (e) {
        console.error("Session creation error:", e);
      }
    }

    // Save message to Firestore if not temp
    if (sessionId && user) {
      addDoc(collection(db, 'users', user.uid, 'sessions', sessionId, 'messages'), {
        role: 'user',
        content: text,
        userId: user.uid,
        sessionId: sessionId,
        timestamp: serverTimestamp()
      });
    }

    setMessages(prev => [...prev, userMessage]);
    setInput('');
    setIsProcessing(true);
    stopVoice(); 

    const modelMsgId = (Date.now() + 1).toString();
    
    try {
      const dateContext = new Date().toLocaleString(undefined, { 
        weekday: 'long', 
        year: 'numeric', 
        month: 'long', 
        day: 'numeric', 
        hour: '2-digit', 
        minute: '2-digit',
        timeZoneName: 'short'
      });

      let fullResponse = "";
      
      const responseText = await chatWithGemini(
        [...messages, userMessage], 
        language, 
        dateContext,
        (partialText) => {
          fullResponse = partialText;
          setMessages(prev => {
            const lastMsg = prev[prev.length - 1];
            if (lastMsg && lastMsg.id === modelMsgId) {
              return [...prev.slice(0, -1), { ...lastMsg, content: partialText }];
            } else {
              return [...prev, { id: modelMsgId, role: 'model', content: partialText }];
            }
          });
        }
      );
      
      setIsProcessing(false);

      if (responseText && !isTempChat && user && sessionId) {
        addDoc(collection(db, 'users', user.uid, 'sessions', sessionId, 'messages'), {
          role: 'model',
          content: responseText,
          userId: user.uid,
          sessionId: sessionId,
          timestamp: serverTimestamp()
        });
      }

      if (responseText) {
        playVoice(responseText); 
      }
    } catch (error: any) {
      if (error.name === 'AbortError') return;
      
      console.error('Error:', error);
      const errorMessage: Message = { 
        id: Date.now().toString(), 
        role: 'model', 
        content: "🚨 **System Error:** Failed to connect to Bharat-OS AI Node. Please check your connectivity or try again in a moment." 
      };
      setMessages(prev => [...prev.filter(m => m.id !== modelMsgId), errorMessage]);
    } finally {
      setIsProcessing(false);
      abortController.current = null;
    }
  };

  const playVoice = async (text: string) => {
    // If already playing or loading, prevent duplicate sessions
    if (isVoiceLoading) return;
    
    stopVoice();
    setIsVoiceLoading(true);
    
    try {
      // Cleanup previous logic: just fetch the audio once
      const base64Audio = await generateSpeech(text, voice);
      setIsVoiceLoading(false);
      
      if (!base64Audio) return;
      
      setIsSpeaking(true);
      setIsPaused(false);
      
      const audioData = atob(base64Audio);
      const arrayBuffer = new ArrayBuffer(audioData.length);
      const view = new Uint8Array(arrayBuffer);
      for (let i = 0; i < audioData.length; i++) {
        view[i] = audioData.charCodeAt(i);
      }

      if (!audioContext.current || audioContext.current.state === 'closed') {
        audioContext.current = new AudioContext({ sampleRate: 24000 });
      }
      
      if (audioContext.current.state === 'suspended') {
        await audioContext.current.resume();
      }
      
      const pcmData = new Int16Array(arrayBuffer);
      const floatData = new Float32Array(pcmData.length);
      for (let i = 0; i < pcmData.length; i++) {
        floatData[i] = pcmData[i] / 32768;
      }

      const audioBuffer = audioContext.current.createBuffer(1, floatData.length, 24000);
      audioBuffer.getChannelData(0).set(floatData);

      const source = audioContext.current.createBufferSource();
      source.buffer = audioBuffer;
      source.connect(audioContext.current.destination);
      source.onended = () => {
        if (!isPaused) setIsSpeaking(false);
      };
      
      sourceNode.current = source;
      source.start();
    } catch (error) {
      console.error('Voice Error:', error);
      setIsVoiceLoading(false);
      setIsSpeaking(false);
    }
  };

  const stopVoice = () => {
    if (sourceNode.current) {
      try {
        sourceNode.current.stop();
        sourceNode.current.disconnect();
      } catch (e) {}
      sourceNode.current = null;
    }
    setIsSpeaking(false);
    setIsPaused(false);

    if (audioContext.current && audioContext.current.state !== 'closed') {
      audioContext.current.suspend();
    }
  };

  const togglePause = async () => {
    if (!audioContext.current) return;
    
    if (audioContext.current.state === 'running') {
      await audioContext.current.suspend();
      setIsPaused(true);
    } else if (audioContext.current.state === 'suspended') {
      await audioContext.current.resume();
      setIsPaused(false);
    }
  };

  const handleAuth = async (e: React.FormEvent) => {
    e.preventDefault();
    setAuthError('');
    setIsAuthenticating(true);
    try {
      if (authMode === 'login') {
        await signInWithEmailAndPassword(auth, email, password);
      } else {
        await createUserWithEmailAndPassword(auth, email, password);
      }
    } catch (err: any) {
      setAuthError(err.message);
    } finally {
      setIsAuthenticating(false);
    }
  };

  const handleLogout = async () => {
    await signOut(auth);
    setMessages([{ id: '1', role: 'model', content: "Namaste! I am Bharat-OS AI. How can I assist you today?" }]);
  };

  const loadSession = async (session: any) => {
    if (!user) return;
    setCurrentSessionId(session.id);
    setIsTempChat(false);
    setShowHistory(false);
    try {
      const q = query(
        collection(db, 'users', user.uid, 'sessions', session.id, 'messages'),
        orderBy('timestamp', 'asc')
      );
      const querySnapshot = await getDocs(q);
      const msgs = querySnapshot.docs.map(doc => ({ id: doc.id, ...doc.data() } as Message));
      if (msgs.length > 0) setMessages(msgs);
    } catch (e) {
      console.error("Load session error:", e);
    }
  };

  const deleteSession = async (e: React.MouseEvent, sessionId: string) => {
    e.stopPropagation();
    if (!user) return;
    try {
      await deleteDoc(doc(db, 'users', user.uid, 'sessions', sessionId));
      loadHistory(user.uid);
      if (currentSessionId === sessionId) startNewChat();
    } catch (e) {
      console.error("Delete error:", e);
    }
  };

  return (
    <div className={`flex flex-col h-screen overflow-hidden font-sans selection:bg-primary selection:text-white transition-colors duration-500 ${isTempChat ? 'bg-black' : 'bg-os-bg'}`}>
      {/* Global System Bar */}
      <div className={`${deviceType === 'mobile' ? 'h-8 px-3' : 'h-12 px-6'} bg-black border-b border-os-border flex items-center justify-between z-[70] relative overflow-hidden transition-all duration-300`}>
        <div className="absolute inset-0 bg-gradient-to-r from-primary/10 via-transparent to-accent/10 opacity-50" />
        <div className="flex items-center gap-2 md:gap-6 relative z-10">
          <div className="flex items-center gap-1.5 md:gap-3">
            <div className={`${deviceType === 'mobile' ? 'w-2 h-2' : 'w-3 h-3'} bg-primary rounded-full animate-pulse shadow-[0_0_15px_rgba(255,107,53,0.9)]`} />
            <span className={`${deviceType === 'mobile' ? 'text-[10px]' : 'text-base'} font-mono font-black text-primary uppercase tracking-widest`}>
              {deviceType === 'mobile' ? 'BH-NODE' : 'BHARAT-OS NODE :: ALPHA-01'}
            </span>
          </div>
          <div className={`h-4 md:h-5 w-px bg-os-border ${deviceType === 'mobile' ? 'mx-1' : ''}`} />
          <span className={`${deviceType === 'mobile' ? 'text-[9px]' : 'text-base'} font-mono text-gray-400 uppercase tracking-tight md:tracking-wider font-bold`}>
            {deviceType === 'mobile' ? 'Stat:' : 'Status:'} <span className="text-white">{deviceType === 'mobile' ? 'OK' : 'Optimal Integration'}</span>
          </span>
        </div>
        <div className="flex items-center gap-3 md:gap-8 relative z-10">
          <div className={`${deviceType === 'mobile' ? 'px-2 py-0.5 border-none' : 'px-4 py-1.5 border border-accent/20'} flex items-center gap-1.5 md:gap-3 bg-accent/10 rounded-full transition-all`}>
            <span className={`${deviceType === 'mobile' ? 'text-[9px]' : 'text-base'} font-mono text-accent uppercase font-black tracking-widest animate-pulse`}>
              ● {deviceType === 'mobile' ? 'LIVE' : 'System Live'}
            </span>
          </div>
          <div className="flex items-center gap-1 md:gap-4">
            <div className={`${deviceType === 'mobile' ? 'w-1.5 h-1.5' : 'w-2.5 h-2.5'} bg-os-border rounded-full`} />
            <div className={`${deviceType === 'mobile' ? 'w-1.5 h-1.5' : 'w-2.5 h-2.5'} bg-accent rounded-full shadow-[0_0_12px_rgba(37,161,142,0.9)]`} />
          </div>
        </div>
      </div>

      <div className="flex flex-1 overflow-hidden">
        {/* Sidebar - Terminal Rail style */}
      <aside className="w-16 md:w-20 bg-os-surface border-r border-os-border flex flex-col items-center py-4 z-20 overflow-y-auto custom-scrollbar">
        <div className="w-10 h-10 bg-primary flex items-center justify-center rounded-lg shadow-[0_0_15px_rgba(255,107,53,0.4)] cursor-pointer mb-8 shrink-0" onClick={() => startNewChat()}>
          <Cpu className="text-white w-6 h-6" />
        </div>
        
        <nav className="flex flex-col gap-4">
          <SidebarIcon icon={<History size={18} />} active={showHistory} onClick={() => setShowHistory(!showHistory)} title="History" />
        </nav>

        <div className="mt-auto flex flex-col items-center gap-2 pb-4 shrink-0">
          <SidebarIcon icon={<Ghost size={18} />} active={isTempChat} onClick={() => startNewChat(!isTempChat)} title="Ghost Mode" />
          <SidebarIcon icon={<Search size={18} />} title="Search" />
          <SidebarIcon icon={<Command size={18} />} title="Commands" />
          <SidebarIcon icon={<SettingsIcon size={18} />} title="Settings" />
          
          <div className="h-px w-6 bg-os-border my-2" />

          {user ? (
            <button onClick={handleLogout} className="p-2 text-gray-500 hover:text-red-400 transition-all group flex flex-col items-center gap-1" title="Logout">
              <LogOut size={18} />
              <span className="text-[7px] font-bold uppercase opacity-0 group-hover:opacity-100 transition-opacity">Exit</span>
            </button>
          ) : (
            <button onClick={() => setAuthMode('login')} className="p-2 text-accent hover:scale-110 transition-all" title="Sign In">
              <UserIcon size={18} />
            </button>
          )}
          <div className="flex flex-col items-center gap-4 text-[9px] font-mono text-gray-500 uppercase tracking-widest [writing-mode:vertical-rl] rotate-180 mt-2 opacity-50">
            Bharat-OS
          </div>
        </div>
      </aside>

      {/* History Slide-out */}
      <AnimatePresence>
        {showHistory && (
          <motion.div
            initial={{ x: -300 }}
            animate={{ x: 0 }}
            exit={{ x: -300 }}
            className="fixed left-16 md:left-20 top-0 bottom-0 w-64 bg-os-surface/95 backdrop-blur-xl border-r border-os-border z-10 p-4 pt-16 overflow-y-auto"
          >
            <div className="text-[10px] uppercase font-bold tracking-[0.2em] text-gray-500 mb-6 px-2">Knowledge Archive</div>
            <div className="space-y-2">
              {historySessions.length === 0 ? (
                <div className="p-4 text-center text-[10px] text-gray-600 font-mono italic">No permanent logs found.</div>
              ) : (
                historySessions.map(session => (
                  <div 
                    key={session.id}
                    onClick={() => loadSession(session)}
                    className={`group p-3 rounded-xl cursor-pointer transition-all flex items-center justify-between ${currentSessionId === session.id ? 'bg-accent/20 border border-accent/20 font-bold' : 'hover:bg-white/5 border border-transparent'}`}
                  >
                    <div className="truncate text-xs text-gray-300">{session.title}</div>
                    <button onClick={(e) => deleteSession(e, session.id)} className="opacity-0 group-hover:opacity-100 p-1 hover:text-red-400 transition-all">
                      <Trash2 size={12} />
                    </button>
                  </div>
                ))
              )}
            </div>
          </motion.div>
        )}
      </AnimatePresence>

      {/* Main Content Area */}
      <main className="flex-1 flex flex-col relative overflow-hidden">
        {/* Auth Overlay */}
        <AnimatePresence>
          {authMode && (
            <motion.div 
              initial={{ opacity: 0 }}
              animate={{ opacity: 1 }}
              exit={{ opacity: 0 }}
              className="absolute inset-0 bg-os-bg/90 backdrop-blur-2xl z-50 flex items-center justify-center p-6"
            >
              <motion.div 
                initial={{ scale: 0.9, y: 20 }}
                animate={{ scale: 1, y: 0 }}
                className="w-full max-w-md bg-os-surface border border-os-border rounded-3xl p-8 shadow-2xl relative overflow-hidden"
              >
                <div className="absolute top-0 left-0 w-full h-1 bg-gradient-to-r from-transparent via-accent to-transparent shadow-[0_0_20px_rgba(20,184,166,0.5)]" />
                
                <button 
                  onClick={() => setAuthMode(null)}
                  className="absolute top-4 right-4 text-gray-500 hover:text-white transition-colors"
                >
                  <Square size={16} />
                </button>

                <div className="flex flex-col items-center mb-8">
                  <div className="w-16 h-16 bg-primary flex items-center justify-center rounded-2xl mb-4 glow-primary">
                    <Cpu className="text-white w-8 h-8" />
                  </div>
                  <h2 className="text-2xl font-display uppercase tracking-[0.2em] text-white">
                    Bharat-OS <span className="text-accent">AI</span>
                  </h2>
                  <p className="text-[10px] text-gray-500 mt-2 font-mono uppercase tracking-widest text-center">
                    Unified Intelligence • {authMode === 'login' ? 'Citizen Access' : 'Create Identity'}
                  </p>
                </div>

                <form onSubmit={handleAuth} className="space-y-4">
                  <div className="relative">
                    <Mail className="absolute left-4 top-1/2 -translate-y-1/2 text-gray-500 w-4 h-4" />
                    <input 
                      type="email"
                      value={email}
                      onChange={(e) => setEmail(e.target.value)}
                      placeholder="Email Identity"
                      className="w-full bg-os-bg border border-os-border rounded-xl py-3 pl-12 pr-4 text-sm focus:outline-none focus:border-accent transition-all text-white"
                      required
                    />
                  </div>
                  <div className="relative">
                    <Lock className="absolute left-4 top-1/2 -translate-y-1/2 text-gray-500 w-4 h-4" />
                    <input 
                      type="password"
                      value={password}
                      onChange={(e) => setPassword(e.target.value)}
                      placeholder="Access Token"
                      className="w-full bg-os-bg border border-os-border rounded-xl py-3 pl-12 pr-4 text-sm focus:outline-none focus:border-accent transition-all text-white"
                      required
                    />
                  </div>

                  {authError && (
                    <div className="p-3 bg-red-500/10 border border-red-500/20 rounded-xl text-red-500 text-[10px] font-mono leading-relaxed">
                      ERROR: {authError}
                    </div>
                  )}

                  <button 
                    type="submit"
                    disabled={isAuthenticating}
                    className="w-full bg-accent hover:bg-accent/90 text-white font-bold py-4 rounded-xl shadow-lg transition-all active:scale-95 flex items-center justify-center gap-2 uppercase tracking-[0.2em] text-xs"
                  >
                    {isAuthenticating ? <Loader2 className="animate-spin" size={16} /> : (authMode === 'login' ? 'Engage Node' : 'Initialize Identity')}
                  </button>
                </form>

                <div className="mt-8 flex flex-col items-center gap-2">
                  <p className="text-[10px] text-gray-600 uppercase font-mono tracking-widest">
                    {authMode === 'login' ? "Don't have an identity?" : "Already have an identity?"}
                  </p>
                  <button 
                    onClick={() => setAuthMode(authMode === 'login' ? 'signup' : 'login')}
                    className="text-xs text-accent font-bold hover:underline transition-all"
                  >
                    {authMode === 'login' ? 'Generate New Identity' : 'Access Existing Identity'}
                  </button>
                </div>
              </motion.div>
            </motion.div>
          )}
        </AnimatePresence>

        {/* Interaction Header */}
        <header className={`${deviceType === 'mobile' ? 'h-12 px-4' : 'h-16 px-6'} border-b border-os-border flex items-center justify-between bg-os-surface/40 backdrop-blur-md sticky top-0 z-[60] text-white transition-all`}>
          <div className="absolute top-0 left-0 w-full h-[1px] bg-gradient-to-r from-primary via-white to-accent opacity-30" />
          <div className="flex items-center gap-3 md:gap-6">
            <div className="flex items-center gap-2 md:gap-3">
              <div className={`${deviceType === 'mobile' ? 'p-1.5' : 'p-2'} bg-primary/20 rounded-lg`}>
                <Cpu className={`text-primary ${deviceType === 'mobile' ? 'w-4 h-4' : 'w-5 h-5'}`} />
              </div>
              <h1 className={`${deviceType === 'mobile' ? 'text-sm' : 'text-2xl'} font-display uppercase tracking-widest text-primary`}>
                BHARAT <span className="text-white">AI</span>
              </h1>
            </div>
            <div className="h-4 w-px bg-os-border hidden sm:block" />
            <div className={`hidden sm:flex items-center gap-2 px-2 py-0.5 border rounded text-[10px] font-bold uppercase tracking-widest ${isTempChat ? 'bg-red-500/10 border-red-500/20 text-red-400' : 'bg-accent/10 border-accent/20 text-accent'}`}>
              {isTempChat ? 'Incognito' : 'Unified Core'}
            </div>
          </div>

          <div className="flex items-center gap-6">
            <div className="relative">
              <button 
                onClick={() => setShowVoiceSettings(!showVoiceSettings)}
                className={`flex items-center gap-2 px-3 py-1 bg-white/5 rounded-full border transition-all ${showVoiceSettings ? 'border-accent bg-accent/10' : 'border-white/10 hover:border-white/20'}`}
              >
                <Volume2 size={14} className="text-accent" />
                <span className="text-[10px] font-bold uppercase tracking-tight text-white">{voice}</span>
              </button>

              <AnimatePresence>
                {showVoiceSettings && (
                  <motion.div 
                    initial={{ opacity: 0, scale: 0.95, y: 10 }}
                    animate={{ opacity: 1, scale: 1, y: 0 }}
                    exit={{ opacity: 0, scale: 0.95, y: 10 }}
                    className="absolute right-0 mt-2 w-48 bg-os-surface border border-os-border rounded-xl shadow-2xl p-2 z-50"
                  >
                    <div className="text-[9px] font-bold uppercase tracking-widest text-gray-500 p-2 border-b border-os-border mb-1">
                      Choose Voice
                    </div>
                    {(Object.keys(VOICES) as Voice[]).map(v => (
                      <button
                        key={v}
                        onClick={() => {
                          setVoice(v);
                          setShowVoiceSettings(false);
                        }}
                        className={`w-full text-left p-2 rounded-lg transition-all flex flex-col ${voice === v ? 'bg-accent/20 text-accent' : 'text-gray-400 hover:bg-white/5 hover:text-white'}`}
                      >
                        <span className="text-xs font-bold">{VOICES[v].name}</span>
                        <span className="text-[9px] opacity-70 leading-none mt-1">{VOICES[v].description}</span>
                      </button>
                    ))}
                  </motion.div>
                )}
              </AnimatePresence>
            </div>

            <div className="hidden sm:flex items-center gap-4 px-3 py-1 bg-white/5 rounded-full border border-white/10">
              <Languages size={14} className="text-accent" />
              <div className="flex gap-2">
                {(Object.keys(LANGUAGES) as Language[]).map(lang => (
                  <button
                    key={lang}
                    onClick={() => setLanguage(lang)}
                    className={`text-[10px] uppercase font-bold tracking-tighter px-2 py-0.5 rounded transition-all ${
                      language === lang ? 'bg-accent text-white' : 'text-gray-500 hover:text-white'
                    }`}
                  >
                    {LANGUAGES[lang].name}
                  </button>
                ))}
              </div>
            </div>
            
            <div className="flex items-center gap-4 text-gray-400">
              <div className="flex flex-col items-end leading-none">
                <span className="text-[10px] font-mono tracking-tighter uppercase opacity-50">Local Node</span>
                <span className="text-xs font-mono font-bold whitespace-nowrap">
                  {currentTime.toLocaleDateString(undefined, { day: '2-digit', month: 'short', year: 'numeric' })}
                </span>
                <span className="text-[10px] font-mono text-accent">
                  {currentTime.toLocaleTimeString(undefined, { hour: '2-digit', minute: '2-digit', second: '2-digit', hour12: false })}
                </span>
              </div>
              <div className="h-8 w-px bg-os-border mx-2" />
              <Wifi size={14} />
              <Battery size={14} />
              <span className="text-[10px] font-mono">100%</span>
            </div>
          </div>
        </header>

        {/* Chat Log */}
        <div className="flex-1 overflow-y-auto p-6 md:px-12 lg:px-24 space-y-8 custom-scrollbar">
          <AnimatePresence initial={false}>
            {messages.map((msg) => (
              <motion.div
                key={msg.id}
                initial={{ opacity: 0, y: 20 }}
                animate={{ opacity: 1, y: 0 }}
                className={`flex ${msg.role === 'user' ? 'justify-end' : 'justify-start'}`}
              >
                <div 
                  className={`max-w-[85%] md:max-w-2xl p-4 md:p-6 rounded-2xl ${
                    msg.role === 'user' 
                      ? 'bg-primary text-white ml-auto rounded-tr-none glow-primary' 
                      : 'bg-os-surface border border-os-border text-gray-200 rounded-tl-none'
                  }`}
                >
                  <div className="flex items-center gap-2 mb-2 text-[10px] uppercase font-bold tracking-widest opacity-50">
                    {msg.role === 'user' ? 'Citizen' : isTempChat ? 'Shadow-Node' : 'Bharat-OS AI'}
                    {isTempChat && msg.role === 'model' && <Ghost size={10} className="text-red-400" />}
                  </div>
                  <div className="prose prose-invert max-w-none prose-p:leading-relaxed">
                    <ReactMarkdown 
                      remarkPlugins={[remarkMath]} 
                      rehypePlugins={[rehypeKatex]}
                    >
                      {msg.content}
                    </ReactMarkdown>
                  </div>
                  {msg.role === 'model' && (
                    <div className="mt-4 flex items-center gap-2">
                      <button 
                        onClick={() => (isSpeaking && !isPaused) ? stopVoice() : playVoice(msg.content)}
                        disabled={isVoiceLoading}
                        className={`p-2 rounded-full transition-colors group relative ${isVoiceLoading ? 'bg-accent/20 cursor-wait' : 'bg-white/5 hover:bg-white/10'}`}
                        title={isSpeaking ? "Stop Voice" : "Listen"}
                      >
                        {isVoiceLoading ? (
                          <div className="w-3.5 h-3.5 border-2 border-accent border-t-transparent rounded-full animate-spin" />
                        ) : (isSpeaking && !isPaused) ? (
                          <VolumeX size={14} className="text-red-400" />
                        ) : (
                          <Volume2 size={14} className="text-accent" />
                        )}
                      </button>

                      {isSpeaking && (
                        <button 
                          onClick={togglePause}
                          className="p-2 rounded-full bg-white/5 hover:bg-white/10 transition-colors"
                          title={isPaused ? "Resume" : "Pause"}
                        >
                          {isPaused ? (
                            <Play size={14} className="text-green-400" />
                          ) : (
                            <CirclePause size={14} className="text-yellow-400" />
                          )}
                        </button>
                      )}
                    </div>
                  )}
                </div>
              </motion.div>
            ))}
          </AnimatePresence>
          {isProcessing && (
            <div className="flex justify-start items-center gap-4">
              <div className="bg-os-surface px-4 py-3 rounded-2xl border border-os-border flex items-center gap-2">
                <div className="w-1.5 h-1.5 bg-accent rounded-full animate-bounce [animation-duration:0.6s]" style={{ animationDelay: '0ms' }} />
                <div className="w-1.5 h-1.5 bg-accent rounded-full animate-bounce [animation-duration:0.6s]" style={{ animationDelay: '150ms' }} />
                <div className="w-1.5 h-1.5 bg-accent rounded-full animate-bounce [animation-duration:0.6s]" style={{ animationDelay: '300ms' }} />
              </div>
              <button 
                onClick={stopResponse}
                className="flex items-center gap-2 px-3 py-1.5 bg-red-500/10 border border-red-500/20 rounded-full text-[10px] text-red-500 font-bold uppercase tracking-widest hover:bg-red-500/20 transition-all"
              >
                <Square size={10} fill="currentColor" />
                Stop Response
              </button>
            </div>
          )}
          <div ref={chatEndRef} />
        </div>
      </main>
    </div>

    {/* Dynamic Search/Input Bar - Ultra Compact Version */}
    <div className="p-2 bg-gradient-to-t from-black via-black/95 to-transparent z-[80] border-t border-os-border/20 transition-all">
      <div className={`${deviceType === 'mobile' ? 'max-w-full' : 'max-w-2xl'} mx-auto`}>
        {/* Main Search Input */}
        <div className={`flex items-center gap-2 bg-os-surface/95 backdrop-blur-3xl border border-os-border/40 rounded-lg ${deviceType === 'mobile' ? 'p-1 px-2' : 'p-1.5 px-3'} shadow-xl focus-within:border-accent/40 transition-all`}>
          <Search size={14} className="text-gray-600" />
          <textarea
            value={input}
            onChange={(e) => setInput(e.target.value)}
            onKeyDown={(e) => e.key === 'Enter' && !e.shiftKey && handleSend()}
            placeholder={deviceType === 'mobile' ? "Search..." : "Ask neural gateway..."}
            className={`flex-1 bg-transparent border-none py-1.5 px-1 text-xs focus:outline-none resize-none min-h-[32px] max-h-24 text-gray-200 placeholder:text-gray-700`}
            rows={1}
          />
          
          <div className="flex items-center gap-1.5">
            <button
              onClick={startListening}
              disabled={isListening || isProcessing}
              className={`p-1.5 rounded-md transition-all relative ${
                isListening ? 'bg-red-500 text-white' : 'text-gray-500 hover:text-white'
              }`}
              title="Voice"
            >
              <Square size={12} fill="currentColor" className={isListening ? 'block' : 'hidden'} />
              {!isListening && <Mic size={16} />}
            </button>
            
            <button
              onClick={() => handleSend()}
              disabled={!input.trim() || isProcessing}
              className="p-1.5 bg-accent/20 text-accent border border-accent/30 rounded-md hover:bg-accent hover:text-white transition-all"
              title="Send"
            >
              <Send size={14} />
            </button>
          </div>
        </div>
      </div>
    </div>
  </div>
);
}

function SidebarIcon({ icon, active = false, onClick, title }: { icon: React.ReactNode; active?: boolean; onClick?: () => void; title?: string }) {
  return (
    <button 
      onClick={onClick}
      title={title}
      className={`p-2.5 rounded-lg transition-all group relative ${
        active 
          ? 'bg-red-500/30 text-red-500 border border-red-500/50 shadow-[0_0_10px_rgba(239,68,68,0.3)]' 
          : 'text-gray-500 hover:text-white hover:bg-white/5'
      }`}
    >
      {icon}
      {active && title === "Ghost Mode" && (
        <div className="absolute -top-0.5 -right-0.5 w-2 h-2 bg-red-400 rounded-full border border-black shadow-[0_0_5px_rgba(239,68,68,1)]" />
      )}
    </button>
  );
}
