import { useEffect, useRef, useState } from 'react';
import { Bot, X, Send, Maximize2, Sparkles, MessageCircle, LoaderCircle, RefreshCw } from 'lucide-react';
import { Link } from 'react-router-dom';
import { api } from '../services/api';

const initialMessage = 'Xin chào! Rất vui được đồng hành cùng bạn. Bạn muốn xem tình hình tài chính của mình như thế nào hôm nay? Mình có thể giúp bạn kiểm tra thu chi, số dư ví, ngân sách, tiết kiệm, khoản nợ và dòng tiền.';
const REQUEST_TIMEOUT = 210000;

function describeError(error) {
  const status = error.response?.status;
  const code = error.response?.data?.code;
  const serverMessage = error.response?.data?.message;
  if (status === 401) return 'Phiên đăng nhập đã hết hạn. Vui lòng đăng nhập lại.';
  if (status === 403) return 'Tài khoản hiện tại không có quyền sử dụng chức năng này.';
  if (status === 429) return 'Bạn đang gửi yêu cầu quá nhanh. Vui lòng đợi một chút rồi thử lại.';
  if (status === 503 || code?.startsWith('OLLAMA_')) return serverMessage || 'Dịch vụ AI/Ollama hiện chưa khả dụng. Vui lòng thử lại sau.';
  if (status >= 500) return serverMessage || 'Backend gặp lỗi khi xử lý yêu cầu AI.';
  if (status) return serverMessage || 'Yêu cầu không hợp lệ (HTTP ' + status + ').';
  if (error.code === 'ECONNABORTED' || error.code === 'ETIMEDOUT') return 'AI phản hồi quá lâu và yêu cầu đã hết thời gian chờ. Bạn có thể thử lại.';
  if (error.request) return 'Không kết nối được Backend. Hãy kiểm tra mạng hoặc trạng thái máy chủ.';
  return serverMessage || 'Không thể gửi câu hỏi. Vui lòng thử lại.';
}

export default function FloatingAIChat() {
  const [open, setOpen] = useState(false);
  const [messages, setMessages] = useState([{ role: 'assistant', text: initialMessage }]);
  const [draft, setDraft] = useState('');
  const [sending, setSending] = useState(false);
  const [error, setError] = useState('');
  const [conversationId, setConversationId] = useState(null);
  const [retryQuestion, setRetryQuestion] = useState('');
  const endRef = useRef(null);
  const sendingRef = useRef(false);

  useEffect(() => {
    if (open) endRef.current?.scrollIntoView({ behavior: 'smooth', block: 'end' });
  }, [messages, open, sending, error]);

  const sendQuestion = async (question, { addUserMessage = true } = {}) => {
    if (!question || sendingRef.current) return;
    sendingRef.current = true;
    setSending(true);
    setError('');
    setRetryQuestion('');
    if (addUserMessage) setMessages((current) => [...current, { role: 'user', text: question }]);
    try {
      const { data } = await api.post('/ai/chat', {
        message: question,
        ...(conversationId ? { conversationId } : {})
      }, { timeout: REQUEST_TIMEOUT });
      if (typeof data?.reply !== 'string' || !data.reply.trim()) {
        throw Object.assign(new Error('Backend trả về phản hồi AI không đúng định dạng.'), { response: { status: 502, data: { message: 'Backend trả về phản hồi AI không đúng định dạng.' } } });
      }
      if (data.conversationId) setConversationId(data.conversationId);
      setMessages((current) => [...current, { role: 'assistant', text: data.reply }]);
    } catch (requestError) {
      setError(describeError(requestError));
      setRetryQuestion(question);
    } finally {
      sendingRef.current = false;
      setSending(false);
    }
  };

  const send = (event) => {
    event.preventDefault();
    const question = draft.trim();
    if (!question || sendingRef.current) return;
    setDraft('');
    sendQuestion(question);
  };

  const retry = () => {
    if (retryQuestion) sendQuestion(retryQuestion, { addUserMessage: false });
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
          {error && <div role="alert" className="rounded-xl bg-rose-50 px-3 py-2 text-xs text-rose-700"><p>{error}</p><button type="button" onClick={retry} disabled={sending || !retryQuestion} className="mt-2 inline-flex items-center gap-1 font-semibold underline disabled:opacity-50"><RefreshCw size={12}/> Thử lại</button></div>}
          <div ref={endRef}/>
        </div>
        <form onSubmit={send} className="flex items-end gap-2 border-t border-slate-100 bg-white p-3">
          <textarea value={draft} onChange={(event) => setDraft(event.target.value)} onKeyDown={(event) => { if (event.key === 'Enter' && !event.shiftKey) { event.preventDefault(); event.currentTarget.form?.requestSubmit(); } }} rows={1} disabled={sending} placeholder="Nhập câu hỏi của bạn…" aria-label="Tin nhắn gửi SafeSpend AI" className="max-h-28 min-w-0 flex-1 resize-y rounded-xl border border-slate-200 bg-slate-50 px-3.5 py-3 text-sm outline-none transition placeholder:text-slate-400 focus:border-emerald-500 focus:bg-white focus:ring-4 focus:ring-emerald-500/10 disabled:opacity-60"/>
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
