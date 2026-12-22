import { useEffect, useRef, useState } from 'react';
import { Bot, X, Send, Maximize2, Sparkles, MessageCircle, LoaderCircle } from 'lucide-react';
import { Link } from 'react-router-dom';
import { api } from '../services/api';

export default function FloatingAIChat() {
  const [open, setOpen] = useState(false);
  const [messages, setMessages] = useState([{ role: 'assistant', text: 'Xin chào! Rất vui được đồng hành cùng bạn. Bạn muốn xem tình hình tài chính của mình như thế nào hôm nay? Mình có thể giúp bạn kiểm tra thu chi, số dư ví, ngân sách, tiết kiệm, khoản nợ và dòng tiền.' }]);
  const [draft, setDraft] = useState('');
  const [sending, setSending] = useState(false);
  const [error, setError] = useState('');
  const endRef = useRef(null);

  useEffect(() => {
    if (open) endRef.current?.scrollIntoView({ behavior: 'smooth', block: 'end' });
  }, [messages, open]);

  const send = async (event) => {
    event.preventDefault();
    const question = draft.trim();
    if (!question || sending) return;
    setDraft('');
    setError('');
    setMessages((current) => [...current, { role: 'user', text: question }]);
    setSending(true);
    try {
      const { data } = await api.post('/ai/chat', { message: question });
      setMessages((current) => [...current, { role: 'assistant', text: data.reply || 'Mình chưa có câu trả lời cho nội dung này.' }]);
    } catch (err) {
      setError(err.response?.data?.message || 'Không thể kết nối SafeSpend AI. Hãy thử lại sau.');
    } finally {
      setSending(false);
    }
  };

  return (
    <div className="fixed bottom-5 right-5 z-[80] flex flex-col items-end gap-3">
      {open && <section aria-label="Trò chuyện với SafeSpend AI" className="flex h-[min(520px,calc(100dvh-110px))] w-[min(380px,calc(100vw-28px))] flex-col overflow-hidden rounded-2xl border border-emerald-100 bg-white shadow-2xl shadow-slate-900/20">
        <header className="flex items-center justify-between bg-gradient-to-r from-emerald-800 to-emerald-600 px-4 py-3.5 text-white">
          <div className="flex items-center gap-3"><span className="grid h-10 w-10 place-items-center rounded-xl bg-white/15"><Bot size={22}/></span><div><p className="text-sm font-bold">SafeSpend AI</p><p className="text-[11px] text-emerald-100">Trợ lý tài chính của bạn</p></div></div>
          <div className="flex items-center gap-1"><Link to="/ai" title="Mở trợ lý AI đầy đủ" className="rounded-lg p-2 text-white/85 transition hover:bg-white/15 hover:text-white"><Maximize2 size={17}/></Link><button type="button" onClick={() => setOpen(false)} aria-label="Đóng cửa sổ chat" className="rounded-lg p-2 text-white/85 transition hover:bg-white/15 hover:text-white"><X size={19}/></button></div>
        </header>
        <div className="flex items-center gap-2 border-b border-emerald-50 bg-emerald-50/70 px-4 py-2 text-[11px] text-emerald-800"><Sparkles size={13}/> Hỏi nhanh về chi tiêu, ngân sách và tiết kiệm</div>
        <div className="flex-1 space-y-3 overflow-y-auto bg-slate-50/70 p-3">
          {messages.map((message, index) => <div key={index} className={`flex ${message.role === 'user' ? 'justify-end' : 'justify-start'}`}><div className={`max-w-[88%] whitespace-pre-wrap rounded-2xl px-3.5 py-2.5 text-sm leading-6 ${message.role === 'user' ? 'rounded-br-md bg-emerald-700 text-white' : 'rounded-bl-md border border-slate-100 bg-white text-slate-700 shadow-sm'}`}>{message.text}</div></div>)}
          {sending && <div className="flex items-center gap-2 text-xs text-slate-400"><LoaderCircle size={14} className="animate-spin"/> SafeSpend AI đang trả lời…</div>}
          {error && <p role="alert" className="rounded-xl bg-rose-50 px-3 py-2 text-xs text-rose-700">{error}</p>}
          <div ref={endRef}/>
        </div>
        <form onSubmit={send} className="flex items-center gap-2 border-t border-slate-100 bg-white p-3">
          <input value={draft} onChange={(event) => setDraft(event.target.value)} placeholder="Nhập câu hỏi của bạn…" aria-label="Tin nhắn gửi SafeSpend AI" className="min-w-0 flex-1 rounded-xl border border-slate-200 bg-slate-50 px-3.5 py-3 text-sm outline-none transition placeholder:text-slate-400 focus:border-emerald-500 focus:bg-white focus:ring-4 focus:ring-emerald-500/10"/>
          <button type="submit" disabled={!draft.trim() || sending} aria-label="Gửi tin nhắn" className="grid h-11 w-11 shrink-0 place-items-center rounded-xl bg-emerald-700 text-white transition hover:bg-emerald-800 disabled:cursor-not-allowed disabled:opacity-40"><Send size={17}/></button>
        </form>
      </section>}
      <button type="button" onClick={() => setOpen((value) => !value)} aria-label={open ? 'Đóng SafeSpend AI' : 'Mở SafeSpend AI'} className="group flex items-center gap-2 rounded-full bg-gradient-to-br from-emerald-700 to-emerald-500 px-4 py-3 text-white shadow-xl shadow-emerald-900/25 transition hover:-translate-y-0.5 hover:shadow-2xl">
        {open ? <X size={20}/> : <MessageCircle size={21}/>}
        <span className="text-sm font-bold">{open ? 'Đóng chat' : 'Hỏi SafeSpend AI'}</span>
      </button>
    </div>
  );
}
