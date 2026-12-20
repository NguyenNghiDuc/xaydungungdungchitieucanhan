import { useCallback, useEffect, useRef, useState } from 'react';
import { Bot, Send, Upload, TrendingUp, Plus, MessageSquare, Trash2, Sparkles, RefreshCw } from 'lucide-react';
import { api } from '../services/api';

const money = (value) => new Intl.NumberFormat('vi-VN').format(Number(value || 0)) + ' ₫';
const suggestions = [
  'Phân tích tình hình tài chính của tôi trong thời gian gần đây.',
  'Tôi nên cắt giảm khoản chi nào để tiết kiệm hiệu quả hơn?',
  'Hãy giúp tôi lập kế hoạch tiết kiệm trong 3 tháng tới.',
  'Đánh giá các khoản nợ và đề xuất thứ tự thanh toán.'
];

export default function AIChat() {
  const [messages, setMessages] = useState([{ role: 'assistant', text: 'Xin chào! Tôi là SafeSpend AI. Tôi có thể phân tích thu chi, ngân sách, mục tiêu tiết kiệm và các khoản nợ dựa trên dữ liệu tài khoản của bạn.' }]);
  const [text, setText] = useState('');
  const [analysis, setAnalysis] = useState(null);
  const [analysisError, setAnalysisError] = useState('');
  const [aiAvailable, setAiAvailable] = useState(null);
  const [ocr, setOcr] = useState('');
  const [conversations, setConversations] = useState([]);
  const [conversationId, setConversationId] = useState(null);
  const [loadingHistory, setLoadingHistory] = useState(false);
  const [sending, setSending] = useState(false);
  const [pageError, setPageError] = useState('');
  const end = useRef(null);

  const loadConversations = useCallback(async () => {
    try {
      const { data } = await api.get('/ai/conversations');
      setConversations(data);
    } catch { setPageError('Không thể tải lịch sử trò chuyện.'); }
  }, []);

  useEffect(() => {
    api.get('/ai/analysis').then(({ data }) => setAnalysis(data)).catch((error) => setAnalysisError(error.response?.data?.message || 'Không thể tải phân tích'));
    api.get('/ai/status').then(({ data }) => setAiAvailable(data.available)).catch(() => setAiAvailable(false));
    loadConversations();
  }, [loadConversations]);

  useEffect(() => end.current?.scrollIntoView({ behavior: 'smooth' }), [messages]);

  const openConversation = async (id) => {
    setLoadingHistory(true); setPageError('');
    try {
      const { data } = await api.get(`/ai/conversations/${id}`);
      setConversationId(id);
      setMessages(data.messages.map((item) => ({ role: item.role, text: item.content })));
    } catch (error) {
      setPageError(error.response?.data?.message || 'Không thể mở cuộc trò chuyện.');
    } finally { setLoadingHistory(false); }
  };

  const newConversation = () => {
    setConversationId(null);
    setMessages([{ role: 'assistant', text: 'Xin chào! Bạn muốn kiểm tra hoặc cải thiện điều gì trong tình hình tài chính của mình?' }]);
    setText('');
    setPageError('');
  };

  const send = async (event, suggestedText) => {
    event?.preventDefault();
    const question = (suggestedText ?? text).trim();
    if (!question || sending) return;
    setText('');
    setMessages((items) => [...items, { role: 'user', text: question }]);
    setSending(true); setPageError('');
    try {
      const { data } = await api.post('/ai/chat', { message: question, ...(conversationId ? { conversationId } : {}) });
      setConversationId(data.conversationId);
      setMessages((items) => [...items, { role: 'assistant', text: data.reply }]);
      await loadConversations();
    } catch (error) {
      setMessages((items) => [...items, { role: 'assistant', text: error.response?.data?.message || 'Không thể kết nối AI hoặc máy chủ.' }]);
    } finally { setSending(false); }
  };

  const removeConversation = async (event, id) => {
    event.stopPropagation();
    try {
      await api.delete(`/ai/conversations/${id}`);
      setConversations((items) => items.filter((item) => item.id !== id));
      if (conversationId === id) newConversation();
    } catch { setPageError('Không thể xóa cuộc trò chuyện.'); }
  };

  const scan = async (event) => {
    const file = event.target.files?.[0]; if (!file) return;
    if (file.size > 10 * 1024 * 1024) { setOcr('Ảnh không được vượt quá 10MB'); event.target.value = ''; return; }
    const form = new FormData(); form.append('image', file); setOcr('Đang đọc hóa đơn...');
    try {
      const { data } = await api.post('/ai/ocr', form);
      setOcr(`Đọc được: ${data.extracted.merchant || 'Không xác định'} — ${data.extracted.amount ? money(data.extracted.amount) : 'Chưa nhận diện được số tiền'}`);
    } catch (error) { setOcr(error.response?.data?.message || 'Không thể đọc hóa đơn'); }
  };

  return <div>
    <div className="flex flex-wrap items-start justify-between gap-3">
      <div><p className="text-sm text-slate-500">Trí tuệ nhân tạo local · Dữ liệu riêng của tài khoản</p><h1 className="mt-1 text-2xl font-bold">Trợ lý tài chính AI</h1><p className={`mt-2 text-sm ${aiAvailable ? 'text-emerald-600' : 'text-amber-600'}`}>{aiAvailable === null ? 'Đang kiểm tra Ollama…' : aiAvailable ? 'Ollama và model đã sẵn sàng' : 'Ollama hoặc model chưa sẵn sàng'}</p></div>
      <button onClick={newConversation} className="btn-secondary"><Plus size={17}/>Cuộc trò chuyện mới</button>
    </div>
    {pageError && <p className="mt-3 rounded-xl bg-red-50 p-3 text-sm text-red-600">{pageError}</p>}
    <div className="mt-6 grid gap-5 xl:grid-cols-[230px_minmax(0,1fr)_300px]">
      <aside className="card h-fit">
        <h2 className="mb-3 flex items-center gap-2 font-bold"><MessageSquare size={17}/>Lịch sử trò chuyện</h2>
        <div className="max-h-[480px] space-y-1 overflow-y-auto">
          {conversations.length ? conversations.map((item) => <div key={item.id} className={`group flex items-center gap-1 rounded-xl ${conversationId === item.id ? 'bg-emerald-50' : 'hover:bg-slate-50'}`}>
            <button onClick={() => openConversation(item.id)} className="min-w-0 flex-1 px-3 py-2 text-left text-sm"><span className="block truncate font-medium">{item.title}</span><span className="text-xs text-slate-400">{item._count?.messages ?? 0} tin nhắn</span></button>
            <button title="Xóa cuộc trò chuyện" onClick={(event) => removeConversation(event, item.id)} className="mr-2 rounded-lg p-2 text-slate-400 hover:bg-red-50 hover:text-red-600"><Trash2 size={15}/></button>
          </div>) : <p className="text-xs text-slate-400">Chưa có cuộc trò chuyện đã lưu.</p>}
        </div>
      </aside>

      <section className="card flex h-[650px] min-w-0 flex-col p-0">
        <div className="flex items-center gap-3 border-b p-4"><div className="grid h-10 w-10 place-items-center rounded-xl bg-emerald-100 text-emerald-700"><Bot/></div><div><p className="font-bold">SafeSpend AI</p><p className="text-xs text-emerald-600">Tư vấn dựa trên dữ liệu tài chính của bạn</p></div></div>
        <div className="flex-1 overflow-y-auto p-4">
          {loadingHistory ? <p className="text-center text-sm text-slate-400">Đang tải hội thoại…</p> : messages.map((item, index) => <div key={index} className={`mb-3 flex ${item.role === 'user' ? 'justify-end' : 'justify-start'}`}><div className={`max-w-[88%] whitespace-pre-wrap rounded-2xl px-4 py-3 text-sm leading-6 ${item.role === 'user' ? 'bg-emerald-600 text-white' : 'bg-slate-100 text-slate-700'}`}>{item.text}</div></div>)}
          {sending && <div className="mb-3 flex"><div className="rounded-2xl bg-slate-100 px-4 py-3 text-sm text-slate-500"><span className="inline-flex items-center gap-2"><Sparkles size={15}/>AI đang phân tích dữ liệu…</span></div></div>}
          <div ref={end}/>
        </div>
        {messages.length <= 1 && <div className="flex flex-wrap gap-2 border-t px-4 py-3">{suggestions.map((item) => <button key={item} onClick={() => send(null, item)} disabled={sending || !aiAvailable} className="rounded-full border px-3 py-2 text-left text-xs text-slate-600 hover:border-emerald-400 hover:text-emerald-700 disabled:opacity-50">{item}</button>)}</div>}
        <form onSubmit={send} className="flex gap-2 border-t p-4"><input className="input min-w-0" placeholder="Hỏi về chi tiêu, ngân sách, tiết kiệm..." value={text} onChange={(event) => setText(event.target.value)} disabled={sending}/><button disabled={sending || !text.trim()} className="grid h-10 w-12 shrink-0 place-items-center rounded-xl bg-emerald-600 text-white disabled:opacity-50"><Send size={18}/></button></form>
      </section>

      <div className="space-y-5">
        <div className="card"><h2 className="flex items-center gap-2 font-bold"><TrendingUp size={18}/>Phân tích & dự báo</h2>{analysis ? <div className="mt-4 space-y-3 text-sm"><div className="rounded-xl bg-emerald-50 p-3"><p className="text-slate-500">Chi tiêu trung bình/tháng</p><p className="mt-1 font-bold text-emerald-700">{money(analysis.averageMonthlyExpense)}</p></div><div className="rounded-xl bg-blue-50 p-3"><p className="text-slate-500">Dự báo tháng tới</p><p className="mt-1 font-bold text-blue-700">{money(analysis.forecastNextMonth)}</p></div>{analysis.budgetWarnings.length > 0 && <p className="rounded-xl bg-red-50 p-3 text-red-600">{analysis.budgetWarnings.length} danh mục đã sử dụng ít nhất 80% ngân sách</p>}</div> : analysisError ? <p className="mt-4 text-sm text-red-600">{analysisError}</p> : <p className="mt-4 text-sm text-slate-400">Đang phân tích...</p>}</div>
        <div className="card"><h2 className="flex items-center gap-2 font-bold"><Upload size={18}/>OCR hóa đơn</h2><p className="mt-2 text-sm text-slate-500">Tải ảnh hóa đơn để trích xuất nội dung.</p><label className="btn-secondary mt-4 w-full cursor-pointer"><Upload size={17}/>Chọn ảnh<input type="file" accept="image/*" className="hidden" onChange={scan}/></label>{ocr && <p className="mt-3 rounded-xl bg-slate-50 p-3 text-xs text-slate-600">{ocr}</p>}</div>
        <div className="card"><h2 className="flex items-center gap-2 font-bold"><RefreshCw size={17}/>Gợi ý sử dụng</h2><p className="mt-2 text-xs leading-5 text-slate-500">Hãy ghi chép giao dịch thường xuyên để AI có dữ liệu phân tích tốt hơn. AI chỉ đưa ra gợi ý tham khảo, không tự động thực hiện giao dịch.</p></div>
      </div>
    </div>
  </div>;
}
