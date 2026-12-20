import { useCallback, useEffect, useRef, useState } from 'react';
import { Bot, Send, Upload, TrendingUp, Plus, MessageSquare, Trash2, Sparkles, RefreshCw, ShieldCheck, CheckCircle2, CircleX } from 'lucide-react';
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
  const [agentInsights, setAgentInsights] = useState(null);
  const [agentError, setAgentError] = useState('');
  const [incomeChange, setIncomeChange] = useState(0);
  const [expenseChange, setExpenseChange] = useState(0);
  const [scenarioMonths, setScenarioMonths] = useState(3);
  const [scenario, setScenario] = useState(null);
  const [scenarioLoading, setScenarioLoading] = useState(false);
  const [weeklyPlan, setWeeklyPlan] = useState(null);
  const [weeklyPlanError, setWeeklyPlanError] = useState('');
  const [weeklyPlanLoading, setWeeklyPlanLoading] = useState(false);
  const [savingsAnalysis, setSavingsAnalysis] = useState(null);
  const [savingsAnalysisError, setSavingsAnalysisError] = useState('');
  const [savingsAnalysisLoading, setSavingsAnalysisLoading] = useState(false);
  const [monthlyBudgetPlan, setMonthlyBudgetPlan] = useState(null);
  const [monthlyBudgetError, setMonthlyBudgetError] = useState('');
  const [monthlyBudgetLoading, setMonthlyBudgetLoading] = useState(false);
  const [monthlyBudgetApplying, setMonthlyBudgetApplying] = useState(false);
  const [monthlyBudgetResult, setMonthlyBudgetResult] = useState('');
  const [cashflowRisk, setCashflowRisk] = useState(null);
  const [cashflowRiskError, setCashflowRiskError] = useState('');
  const [cashflowRiskLoading, setCashflowRiskLoading] = useState(false);
  const [riskAlerts, setRiskAlerts] = useState([]);
  const [riskAlertSummary, setRiskAlertSummary] = useState({ total: 0, pending: 0, confirmed: 0, falsePositive: 0, safe: 0 });
  const [riskAlertFilter, setRiskAlertFilter] = useState('all');
  const [riskAlertError, setRiskAlertError] = useState('');
  const [riskAlertLoading, setRiskAlertLoading] = useState(false);
  const [reviewingRiskAlert, setReviewingRiskAlert] = useState('');
  const [fraudAnalysis, setFraudAnalysis] = useState(null);
  const [fraudError, setFraudError] = useState('');
  const [fraudLoading, setFraudLoading] = useState(false);
  const [optimization, setOptimization] = useState(null);
  const [optimizationError, setOptimizationError] = useState('');
  const [optimizationLoading, setOptimizationLoading] = useState(false);
  const [optimizationApplying, setOptimizationApplying] = useState(false);
  const [optimizationResult, setOptimizationResult] = useState('');
  const [flexibleCut, setFlexibleCut] = useState(10);
  const [essentialCut, setEssentialCut] = useState(0);
  const [extraDebtPayment, setExtraDebtPayment] = useState(0);
  const [optimizationMonths, setOptimizationMonths] = useState(3);
  const [optimizationScenario, setOptimizationScenario] = useState(null);
  const [optimizationScenarioLoading, setOptimizationScenarioLoading] = useState(false);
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
    api.get('/ai/agent/insights').then(({ data }) => setAgentInsights(data)).catch((error) => setAgentError(error.response?.data?.message || 'Không thể tải cảnh báo AI'));
    api.get('/ai/agent/weekly-plan').then(({ data }) => setWeeklyPlan(data)).catch((error) => setWeeklyPlanError(error.response?.data?.message || 'Không thể tạo kế hoạch tuần'));
    api.get('/ai/agent/savings-opportunities').then(({ data }) => setSavingsAnalysis(data)).catch((error) => setSavingsAnalysisError(error.response?.data?.message || 'Không thể phân tích cơ hội tiết kiệm'));
    api.get('/ai/agent/monthly-budget-plan').then(({ data }) => setMonthlyBudgetPlan(data)).catch((error) => setMonthlyBudgetError(error.response?.data?.message || 'Không thể lập ngân sách tháng'));
    api.get('/ai/agent/cashflow-risk').then(({ data }) => setCashflowRisk(data)).catch((error) => setCashflowRiskError(error.response?.data?.message || 'Không thể dự báo dòng tiền'));
    api.get('/ai/agent/financial-optimization').then(({ data }) => setOptimization(data)).catch((error) => setOptimizationError(error.response?.data?.message || 'Không thể tối ưu phân bổ tài chính'));
    api.get('/ai/agent/fraud-detection').then(({ data }) => setFraudAnalysis(data)).catch((error) => setFraudError(error.response?.data?.message || 'Không thể kiểm tra giao dịch đáng ngờ'));
    api.get('/ai/agent/fraud-alerts').then(({ data }) => { setRiskAlerts(data.alerts || []); setRiskAlertSummary(data.summary || {}); }).catch((error) => setRiskAlertError(error.response?.data?.message || 'Không thể tải trung tâm cảnh báo'));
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

  const refreshCashflowRisk = async () => {
    setCashflowRiskLoading(true); setCashflowRiskError('');
    try { const { data } = await api.get('/ai/agent/cashflow-risk'); setCashflowRisk(data); }
    catch (error) { setCashflowRiskError(error.response?.data?.message || 'Không thể cập nhật dự báo dòng tiền.'); }
    finally { setCashflowRiskLoading(false); }
  };

  const refreshWeeklyPlan = async () => {
    setWeeklyPlanLoading(true); setWeeklyPlanError('');
    try {
      const { data } = await api.get('/ai/agent/weekly-plan');
      setWeeklyPlan(data);
    } catch (error) {
      setWeeklyPlanError(error.response?.data?.message || 'Không thể cập nhật kế hoạch tuần.');
    } finally { setWeeklyPlanLoading(false); }
  };

  const refreshSavingsAnalysis = async () => {
    setSavingsAnalysisLoading(true); setSavingsAnalysisError('');
    try {
      const { data } = await api.get('/ai/agent/savings-opportunities');
      setSavingsAnalysis(data);
    } catch (error) {
      setSavingsAnalysisError(error.response?.data?.message || 'Không thể cập nhật phân tích tiết kiệm.');
    } finally { setSavingsAnalysisLoading(false); }
  };

  const refreshMonthlyBudgetPlan = async () => {
    setMonthlyBudgetLoading(true); setMonthlyBudgetError(''); setMonthlyBudgetResult('');
    try { const { data } = await api.get('/ai/agent/monthly-budget-plan'); setMonthlyBudgetPlan(data); }
    catch (error) { setMonthlyBudgetError(error.response?.data?.message || 'Không thể cập nhật ngân sách đề xuất.'); }
    finally { setMonthlyBudgetLoading(false); }
  };

  const updateSuggestedBudget = (categoryId, value) => {
    const amount = Number(value);
    setMonthlyBudgetPlan((current) => current ? ({ ...current,
      suggestions: current.suggestions.map((item) => item.categoryId === categoryId ? { ...item, recommendedAmount: Number.isFinite(amount) ? amount : 0 } : item),
      summary: { ...current.summary, recommendedTotal: current.suggestions.reduce((sum, item) => sum + (item.categoryId === categoryId ? (Number.isFinite(amount) ? amount : 0) : item.recommendedAmount), 0) }
    }) : current);
    setMonthlyBudgetResult('');
  };

  const applyMonthlyBudgetPlan = async () => {
    if (!monthlyBudgetPlan || monthlyBudgetApplying) return;
    const budgets = monthlyBudgetPlan.suggestions.filter((item) => Number(item.recommendedAmount) > 0).map((item) => ({ categoryId: item.categoryId, amount: Number(item.recommendedAmount) }));
    if (!budgets.length) { setMonthlyBudgetError('Cần ít nhất một ngân sách lớn hơn 0.'); return; }
    setMonthlyBudgetApplying(true); setMonthlyBudgetError(''); setMonthlyBudgetResult('');
    try { const { data } = await api.post('/ai/agent/monthly-budget-plan/apply', { budgets }); await refreshMonthlyBudgetPlan(); setMonthlyBudgetResult('Đã áp dụng ' + data.applied + ' ngân sách cho tháng này.'); }
    catch (error) { setMonthlyBudgetError(error.response?.data?.message || 'Không thể áp dụng ngân sách.'); }
    finally { setMonthlyBudgetApplying(false); }
  };

  const loadRiskAlerts = async (status = riskAlertFilter) => {
    setRiskAlertLoading(true); setRiskAlertError('');
    try {
      const { data } = await api.get('/ai/agent/fraud-alerts', { params: { status, limit: 100 } });
      setRiskAlerts(data.alerts || []); setRiskAlertSummary(data.summary || {});
    } catch (error) { setRiskAlertError(error.response?.data?.message || 'Không thể tải trung tâm cảnh báo'); }
    finally { setRiskAlertLoading(false); }
  };

  const reviewRiskAlert = async (id, status) => {
    setReviewingRiskAlert(id); setRiskAlertError('');
    try {
      await api.patch('/ai/agent/fraud-alerts/' + id + '/review', { status });
      await loadRiskAlerts();
      const { data } = await api.get('/ai/agent/fraud-detection');
      setFraudAnalysis(data);
    } catch (error) { setRiskAlertError(error.response?.data?.message || 'Không thể cập nhật trạng thái cảnh báo'); }
    finally { setReviewingRiskAlert(''); }
  };

  const refreshFraudAnalysis = async () => {
    setFraudLoading(true); setFraudError('');
    try { const { data } = await api.get('/ai/agent/fraud-detection'); setFraudAnalysis(data); }
    catch (error) { setFraudError(error.response?.data?.message || 'Không thể cập nhật cảnh báo giao dịch.'); }
    finally { setFraudLoading(false); }
  };

  const refreshOptimization = async () => {
    setOptimizationLoading(true); setOptimizationError(''); setOptimizationResult('');
    try { const { data } = await api.get('/ai/agent/financial-optimization'); setOptimization(data); setOptimizationScenario(null); }
    catch (error) { setOptimizationError(error.response?.data?.message || 'Không thể cập nhật kế hoạch phân bổ.'); }
    finally { setOptimizationLoading(false); }
  };

  const simulateOptimization = async () => {
    setOptimizationScenarioLoading(true); setOptimizationError('');
    try {
      const { data } = await api.post('/ai/agent/financial-optimization/simulate', {
        flexibleCutPercent: Number(flexibleCut), essentialCutPercent: Number(essentialCut),
        extraDebtPayment: Number(extraDebtPayment), months: Number(optimizationMonths)
      });
      setOptimizationScenario(data);
    } catch (error) { setOptimizationError(error.response?.data?.message || 'Không thể mô phỏng phương án phân bổ.'); }
    finally { setOptimizationScenarioLoading(false); }
  };

  const applyOptimization = async () => {
    if (!optimization || optimizationApplying) return;
    const budgets = optimization.categoryAllocations.filter((item) => item.recommendedAmount > 0)
      .map((item) => ({ categoryId: item.categoryId, amount: Number(item.recommendedAmount) }));
    if (!budgets.length) { setOptimizationError('Chưa có danh mục đủ dữ liệu để lưu ngân sách.'); return; }
    setOptimizationApplying(true); setOptimizationError(''); setOptimizationResult('');
    try {
      const { data } = await api.post('/ai/agent/financial-optimization/apply', { budgets });
      await refreshOptimization();
      setOptimizationResult('Đã lưu ' + data.applied + ' ngân sách danh mục. Không có khoản tiền nào được tự động chuyển hoặc thanh toán.');
    } catch (error) { setOptimizationError(error.response?.data?.message || 'Không thể lưu kế hoạch phân bổ.'); }
    finally { setOptimizationApplying(false); }
  };

  const simulateScenario = async () => {
    setScenarioLoading(true);
    try {
      const { data } = await api.post('/ai/agent/simulate', {
        incomeChangePercent: Number(incomeChange),
        expenseChangePercent: Number(expenseChange),
        months: Number(scenarioMonths)
      });
      setScenario(data);
    } catch (error) {
      setPageError(error.response?.data?.message || 'Không thể mô phỏng kịch bản.');
    } finally { setScenarioLoading(false); }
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
        <div className="card">
          <div className="flex items-center justify-between gap-2">
            <h2 className="flex items-center gap-2 font-bold"><TrendingUp size={18}/>Dự báo dòng tiền & nguy cơ thiếu tiền</h2>
            <button type="button" onClick={refreshCashflowRisk} disabled={cashflowRiskLoading} className="rounded-lg p-2 text-slate-500 hover:bg-slate-100" title="Dự báo lại"><RefreshCw size={16}/></button>
          </div>
          <p className="mt-2 text-xs text-slate-500">Dự báo 30 ngày từ số dư ví VND, nhịp thu chi 90 ngày, giao dịch định kỳ và công nợ đến hạn.</p>
          {cashflowRiskError ? <p className="mt-3 text-xs text-red-600">{cashflowRiskError}</p> : cashflowRisk ? <div className="mt-3 space-y-3">
            <div className={cashflowRisk.status === 'critical' ? 'rounded-xl bg-red-50 p-3' : cashflowRisk.status === 'warning' ? 'rounded-xl bg-amber-50 p-3' : 'rounded-xl bg-emerald-50 p-3'}>
              <p className="text-xs font-semibold">{cashflowRisk.status === 'critical' ? 'Nguy cơ thiếu tiền' : cashflowRisk.status === 'warning' ? 'Dự phòng tiền mặt thấp' : 'Dòng tiền dự kiến ổn định'}</p>
              <p className="mt-1 text-[11px] text-slate-600">{cashflowRisk.summary.firstNegativeDate ? 'Có thể âm từ ' + cashflowRisk.summary.firstNegativeDate : 'Mức số dư thấp nhất dự kiến: ' + money(cashflowRisk.summary.lowestProjectedBalance) + ' vào ' + cashflowRisk.summary.lowestBalanceDate}</p>
            </div>
            <div className="grid grid-cols-2 gap-2">
              <div className="rounded-xl bg-slate-50 p-3"><p className="text-[11px] text-slate-500">Số dư sau 30 ngày</p><p className="mt-1 font-bold">{money(cashflowRisk.summary.projectedEndingBalance)}</p></div>
              <div className="rounded-xl bg-slate-50 p-3"><p className="text-[11px] text-slate-500">Thời gian dự phòng</p><p className="mt-1 font-bold">{cashflowRisk.summary.estimatedRunwayDays === null ? 'Chưa đủ dữ liệu' : cashflowRisk.summary.estimatedRunwayDays + ' ngày'}</p></div>
            </div>
            <div className="space-y-2">
              {cashflowRisk.daily.filter((day, index) => index % 5 === 0 || index === cashflowRisk.daily.length - 1).map((day) => <div key={day.date} className="flex items-center justify-between gap-2 text-xs">
                <span className="w-20 text-slate-500">{day.date}</span>
                <div className="h-2 flex-1 overflow-hidden rounded-full bg-slate-100"><div className={day.closingBalance < 0 ? 'h-full rounded-full bg-red-500' : 'h-full rounded-full bg-emerald-500'} style={{ width: Math.max(0, Math.min(100, cashflowRisk.summary.openingBalance > 0 ? day.closingBalance / cashflowRisk.summary.openingBalance * 100 : 0)) + '%' }}/></div>
                <strong className={day.closingBalance < 0 ? 'w-24 text-right text-red-600' : 'w-24 text-right'}>{money(day.closingBalance)}</strong>
              </div>)}
            </div>
            {cashflowRisk.upcomingEvents.length > 0 && <div><p className="mb-2 text-xs font-semibold">Khoản thu/chi đã lên lịch</p>{cashflowRisk.upcomingEvents.slice(0, 5).map((item) => <div key={item.id} className="flex justify-between gap-2 border-b border-slate-100 py-2 text-xs"><span className="min-w-0">{item.date.slice(0, 10)} · {item.title}</span><strong className={item.direction === 'in' ? 'shrink-0 text-emerald-700' : 'shrink-0 text-red-600'}>{item.direction === 'in' ? '+' : '−'}{money(item.amount)}</strong></div>)}</div>}
            {cashflowRisk.recommendations.map((item, index) => <p key={index} className="text-xs text-slate-600">• {item}</p>)}
            <p className="text-[10px] leading-4 text-slate-400">{cashflowRisk.disclaimer}</p>
            {cashflowRisk.dataQuality.truncated && <p className="text-[10px] text-amber-600">Dữ liệu giao dịch đã chạm giới hạn truy vấn.</p>}
          </div> : <p className="mt-3 text-xs text-slate-400">Đang dự báo dòng tiền…</p>}
        </div>
        <div className="card">
          <div className="flex items-center justify-between gap-2">
            <h2 className="flex items-center gap-2 font-bold"><TrendingUp size={18}/>Kế hoạch tài chính 7 ngày</h2>
            <button type="button" onClick={refreshWeeklyPlan} disabled={weeklyPlanLoading} className="rounded-lg p-2 text-slate-500 hover:bg-slate-100" title="Cập nhật kế hoạch"><RefreshCw size={16}/></button>
          </div>
          <p className="mt-2 text-xs text-slate-500">Hạn mức được tính từ chi tiêu 3 tháng hoàn chỉnh, ngân sách hiện tại và số tiền cần dành cho mục tiêu tiết kiệm.</p>
          {weeklyPlanError ? <p className="mt-3 text-xs text-red-600">{weeklyPlanError}</p> : weeklyPlan ? <div className="mt-3 space-y-3">
            <div className="grid grid-cols-2 gap-2">
              <div className="rounded-xl bg-emerald-50 p-3"><p className="text-[11px] text-slate-500">Hạn mức/ngày</p><p className="mt-1 font-bold text-emerald-700">{weeklyPlan.plan.dailySpendingLimit === null ? 'Chưa đủ dữ liệu' : money(weeklyPlan.plan.dailySpendingLimit)}</p></div>
              <div className="rounded-xl bg-blue-50 p-3"><p className="text-[11px] text-slate-500">Hạn mức/tuần</p><p className="mt-1 font-bold text-blue-700">{weeklyPlan.plan.weeklySpendingLimit === null ? 'Chưa đủ dữ liệu' : money(weeklyPlan.plan.weeklySpendingLimit)}</p></div>
            </div>
            <div className="rounded-xl bg-slate-50 p-3 text-xs">
              <div className="flex justify-between gap-2"><span>Đã chi trong tuần</span><strong>{money(weeklyPlan.progress.actualSpending)}</strong></div>
              <div className="mt-1 flex justify-between gap-2"><span>Còn lại theo kế hoạch</span><strong className={weeklyPlan.progress.remainingWeeklyAllowance < 0 ? 'text-red-600' : 'text-emerald-700'}>{weeklyPlan.progress.remainingWeeklyAllowance === null ? '—' : money(weeklyPlan.progress.remainingWeeklyAllowance)}</strong></div>
              <div className="mt-2 h-2 overflow-hidden rounded-full bg-slate-200"><div className="h-full rounded-full bg-emerald-500" style={{ width: weeklyPlan.plan.weeklySpendingLimit > 0 ? Math.min(100, weeklyPlan.progress.actualSpending / weeklyPlan.plan.weeklySpendingLimit * 100) + '%' : '0%' }}/></div>
            </div>
            <div className="space-y-1">
              {weeklyPlan.days.map((day) => <div key={day.date} className="flex items-center justify-between gap-2 rounded-lg border border-slate-100 px-3 py-2 text-xs">
                <span className="w-16 font-medium">{day.label}</span>
                <span className="min-w-0 flex-1 text-right text-slate-500">{day.actualExpense ? 'Đã chi ' + money(day.actualExpense) : 'Chưa ghi nhận chi tiêu'}</span>
                <span className={day.status === 'over' ? 'font-semibold text-red-600' : 'font-semibold text-emerald-700'}>{day.status === 'over' ? 'Vượt' : day.status === 'insufficient_data' ? '—' : 'Ổn'}</span>
              </div>)}
            </div>
            <div className="space-y-1 text-xs text-slate-600">
              {weeklyPlan.recommendations.map((item, index) => <p key={index}>• {item}</p>)}
            </div>
            <p className="text-[10px] leading-4 text-slate-400">{weeklyPlan.disclaimer}</p>
            {weeklyPlan.dataQuality.truncated && <p className="text-[10px] text-amber-600">Dữ liệu đã chạm giới hạn truy vấn.</p>}
          </div> : <p className="mt-3 text-xs text-slate-400">Đang lập kế hoạch…</p>}
        </div>
        <div className="card">
          <div className="flex items-center justify-between gap-2">
            <h2 className="flex items-center gap-2 font-bold"><Sparkles size={18}/>Phát hiện chi bất thường & cơ hội tiết kiệm</h2>
            <button type="button" onClick={refreshSavingsAnalysis} disabled={savingsAnalysisLoading} className="rounded-lg p-2 text-slate-500 hover:bg-slate-100" title="Phân tích lại"><RefreshCw size={16}/></button>
          </div>
          <p className="mt-2 text-xs text-slate-500">So sánh mức chi tháng này với trung bình 3 tháng hoàn chỉnh trước đó và gợi ý thử giảm 10% ở các danh mục phù hợp.</p>
          {savingsAnalysisError ? <p className="mt-3 text-sm text-red-600">{savingsAnalysisError}</p> : savingsAnalysis ? <div className="mt-3 space-y-3">
            <div className="grid grid-cols-2 gap-2">
              <div className="rounded-xl bg-amber-50 p-3"><p className="text-[11px] text-slate-500">Danh mục tăng bất thường</p><p className="mt-1 font-bold text-amber-700">{savingsAnalysis.summary.unusualCategoryCount}</p></div>
              <div className="rounded-xl bg-emerald-50 p-3"><p className="text-[11px] text-slate-500">Có thể tiết kiệm/tháng</p><p className="mt-1 font-bold text-emerald-700">{money(savingsAnalysis.summary.estimatedMonthlySavingsIfCut10Percent)}</p></div>
            </div>
            {savingsAnalysis.opportunities.length ? savingsAnalysis.opportunities.slice(0, 5).map((item) => <div key={item.categoryId || item.category} className="rounded-xl border border-slate-100 p-3">
              <div className="flex items-start justify-between gap-2"><p className="text-xs font-semibold">{item.unusual ? '🟠 ' : ''}{item.category}</p><span className="shrink-0 text-[11px] text-emerald-700">Gợi ý tiết kiệm {money(item.potentialMonthlySavings)}</span></div>
              <p className="mt-1 text-xs text-slate-500">Tháng này: {money(item.spentThisMonth)} · Dự phóng: {money(item.projectedThisMonth)}{item.averagePreviousMonths > 0 ? ' · TB 3 tháng: ' + money(item.averagePreviousMonths) : ''}</p>
              {item.increasePercent !== null && item.increasePercent > 0 && <p className="mt-1 text-xs text-amber-700">Dự phóng cao hơn trung bình {item.increasePercent}%</p>}
              {item.budgetPercent !== null && <p className="mt-1 text-xs text-slate-500">Đã dùng {item.budgetPercent}% ngân sách</p>}
            </div>) : <p className="rounded-xl bg-emerald-50 p-3 text-xs text-emerald-700">Chưa có đủ khoản chi để xác định cơ hội tiết kiệm.</p>}
            {savingsAnalysis.recommendations.slice(0, 4).map((item, index) => <p key={index} className="text-xs text-slate-600">• {item.category}: {item.action}</p>)}
            <p className="text-[10px] leading-4 text-slate-400">{savingsAnalysis.disclaimer}</p>
            {savingsAnalysis.dataQuality.truncated && <p className="text-[10px] text-amber-600">Dữ liệu đã chạm giới hạn truy vấn.</p>}
          </div> : <p className="mt-3 text-xs text-slate-400">Đang phân tích chi tiêu…</p>}
        </div>
        <div className="card">
          <div className="flex items-center justify-between gap-2">
            <h2 className="flex items-center gap-2 font-bold"><TrendingUp size={18}/>Ngân sách tháng do AI đề xuất</h2>
            <button type="button" onClick={refreshMonthlyBudgetPlan} disabled={monthlyBudgetLoading} className="rounded-lg p-2 text-slate-500 hover:bg-slate-100" title="Tạo lại đề xuất"><RefreshCw size={16}/></button>
          </div>
          <p className="mt-2 text-xs text-slate-500">AI phân bổ theo chi tiêu 3 tháng hoàn chỉnh, thu nhập và khoản dành cho mục tiêu tiết kiệm. M có thể chỉnh từng mức trước khi xác nhận.</p>
          {monthlyBudgetError && <p className="mt-3 text-xs text-red-600">{monthlyBudgetError}</p>}
          {monthlyBudgetResult && <p className="mt-3 rounded-lg bg-emerald-50 p-2 text-xs text-emerald-700">{monthlyBudgetResult}</p>}
          {monthlyBudgetPlan ? <div className="mt-3 space-y-3">
            <div className="grid grid-cols-2 gap-2">
              <div className="rounded-xl bg-slate-50 p-3"><p className="text-[11px] text-slate-500">Thu nhập TB/tháng</p><p className="mt-1 font-bold">{money(monthlyBudgetPlan.summary.averageMonthlyIncome)}</p></div>
              <div className="rounded-xl bg-emerald-50 p-3"><p className="text-[11px] text-slate-500">Tổng ngân sách đề xuất</p><p className="mt-1 font-bold text-emerald-700">{money(monthlyBudgetPlan.summary.recommendedTotal)}</p></div>
            </div>
            {monthlyBudgetPlan.suggestions.length ? monthlyBudgetPlan.suggestions.map((item) => <div key={item.categoryId} className="rounded-xl border border-slate-100 p-3">
              <div className="flex items-center justify-between gap-2"><p className="text-xs font-semibold">{item.category}</p><span className="text-[10px] text-slate-400">TB: {money(item.averageMonthlySpend)}</span></div>
              <label className="mt-2 block text-[11px] text-slate-500">Ngân sách tháng (VND)</label>
              <input type="number" min="0" step="10000" value={item.recommendedAmount} onChange={(event) => updateSuggestedBudget(item.categoryId, event.target.value)} className="input mt-1 w-full"/>
              {item.existingBudgetAmount !== null && <p className="mt-1 text-[10px] text-slate-500">Ngân sách hiện tại: {money(item.existingBudgetAmount)}</p>}
            </div>) : <p className="rounded-lg bg-amber-50 p-3 text-xs text-amber-700">Chưa có đủ lịch sử chi tiêu theo danh mục để đề xuất ngân sách.</p>}
            <p className="text-[10px] leading-4 text-slate-400">{monthlyBudgetPlan.disclaimer}</p>
            <button type="button" onClick={applyMonthlyBudgetPlan} disabled={monthlyBudgetApplying || !monthlyBudgetPlan.suggestions.length} className="btn-primary w-full disabled:opacity-50">{monthlyBudgetApplying ? 'Đang áp dụng…' : 'Xác nhận và áp dụng ngân sách'}</button>
          </div> : !monthlyBudgetError && <p className="mt-3 text-xs text-slate-400">Đang tính ngân sách phù hợp…</p>}
          {monthlyBudgetPlan?.dataQuality?.truncated && <p className="mt-2 text-[10px] text-amber-600">Dữ liệu lịch sử đã chạm giới hạn truy vấn.</p>}
        </div>
        <div className="card">
          <div className="flex items-center justify-between gap-2">
            <h2 className="flex items-center gap-2 font-bold"><Sparkles size={18}/>AI kiểm tra giao dịch đáng ngờ</h2>
            <button type="button" onClick={refreshFraudAnalysis} disabled={fraudLoading} className="rounded-lg p-2 text-slate-500 hover:bg-slate-100" title="Kiểm tra lại"><RefreshCw size={16}/></button>
          </div>
          <p className="mt-2 text-xs text-slate-500">Rà soát giao dịch chi VND để tìm khoản có thể bị ghi trùng, số tiền bất thường hoặc nhiều giao dịch dồn dập.</p>
          {fraudError && <p className="mt-3 text-xs text-red-600">{fraudError}</p>}
          {fraudAnalysis ? <div className="mt-3 space-y-3">
            <div className="grid grid-cols-3 gap-2">
              <div className="rounded-xl bg-slate-50 p-2"><p className="text-[10px] text-slate-500">Tín hiệu</p><p className="text-lg font-bold">{fraudAnalysis.summary.signalCount}</p></div>
              <div className="rounded-xl bg-amber-50 p-2"><p className="text-[10px] text-amber-700">Có thể trùng</p><p className="text-lg font-bold text-amber-700">{fraudAnalysis.summary.possibleDuplicates}</p></div>
              <div className="rounded-xl bg-red-50 p-2"><p className="text-[10px] text-red-700">Mức cao</p><p className="text-lg font-bold text-red-700">{fraudAnalysis.summary.highRiskCount}</p></div>
            </div>
            {fraudAnalysis.signals.length ? fraudAnalysis.signals.map((item) => <div key={item.id} className="rounded-xl border border-slate-100 p-3">
              <div className="flex items-center justify-between gap-2"><p className="text-xs font-semibold">{item.title}</p><span className={item.severity === 'high' ? 'shrink-0 rounded-full bg-red-50 px-2 py-1 text-[10px] font-semibold text-red-700' : 'shrink-0 rounded-full bg-amber-50 px-2 py-1 text-[10px] font-semibold text-amber-700'}>{item.severity === 'high' ? 'Cần kiểm tra' : 'Rà soát'}</span></div>
              <p className="mt-1 text-xs text-slate-500">{item.detail}</p>
              {item.transactions.map((transaction) => <div key={transaction.id} className="mt-2 flex items-center justify-between gap-2 text-[11px]"><span className="min-w-0 truncate">{transaction.merchant || transaction.category} · {transaction.wallet} · {new Date(transaction.date).toLocaleString('vi-VN')}</span><strong className="shrink-0">{money(transaction.amount)}</strong></div>)}
              <p className="mt-2 text-xs text-emerald-700">{item.recommendation}</p>
            </div>) : <p className="rounded-xl bg-emerald-50 p-3 text-xs text-emerald-700">Chưa tìm thấy tín hiệu bất thường theo các quy tắc hiện tại.</p>}
            <p className="text-[10px] leading-4 text-slate-400">{fraudAnalysis.disclaimer}</p>
            {fraudAnalysis.dataQuality.truncated && <p className="text-[10px] text-amber-600">Đã chạm giới hạn 5.000 giao dịch.</p>}
          </div> : !fraudError && <p className="mt-3 text-xs text-slate-400">Đang kiểm tra giao dịch…</p>}
        </div>
        <div className="card">
          <div className="flex items-center justify-between gap-2">
            <h2 className="flex items-center gap-2 font-bold"><ShieldCheck size={18}/>Trung tâm xử lý cảnh báo</h2>
            <button type="button" onClick={() => loadRiskAlerts()} disabled={riskAlertLoading} className="rounded-lg p-2 text-slate-500 hover:bg-slate-100" title="Làm mới"><RefreshCw size={16}/></button>
          </div>
          <p className="mt-1 text-xs text-slate-500">Tự xác minh cảnh báo, đánh dấu rủi ro đã xác nhận, cảnh báo nhầm hoặc giao dịch hợp lệ. Lịch sử xử lý được lưu theo tài khoản.</p>
          <div className="mt-3 grid grid-cols-4 gap-2">
            <div className="rounded-lg bg-slate-50 p-2"><p className="text-[10px] text-slate-500">Chờ xử lý</p><strong>{riskAlertSummary.pending || 0}</strong></div>
            <div className="rounded-lg bg-red-50 p-2"><p className="text-[10px] text-red-700">Đã xác nhận</p><strong className="text-red-700">{riskAlertSummary.confirmed || 0}</strong></div>
            <div className="rounded-lg bg-amber-50 p-2"><p className="text-[10px] text-amber-700">Báo nhầm</p><strong className="text-amber-700">{riskAlertSummary.falsePositive || 0}</strong></div>
            <div className="rounded-lg bg-emerald-50 p-2"><p className="text-[10px] text-emerald-700">An toàn</p><strong className="text-emerald-700">{riskAlertSummary.safe || 0}</strong></div>
          </div>
          <select value={riskAlertFilter} onChange={(event) => { setRiskAlertFilter(event.target.value); loadRiskAlerts(event.target.value); }} className="input mt-3 w-full">
            <option value="all">Tất cả cảnh báo</option><option value="pending">Chờ xử lý</option><option value="confirmed">Đã xác nhận rủi ro</option><option value="false_positive">Cảnh báo nhầm</option><option value="safe">Đã xác nhận an toàn</option>
          </select>
          {riskAlertError && <p className="mt-2 text-xs text-red-600">{riskAlertError}</p>}
          {riskAlertLoading ? <p className="mt-3 text-xs text-slate-400">Đang tải cảnh báo…</p> : riskAlerts.length ? <div className="mt-3 space-y-2">
            {riskAlerts.map((alert) => <div key={alert.id} className="rounded-xl border border-slate-100 p-3">
              <div className="flex items-center justify-between gap-2"><p className="text-xs font-semibold">{alert.title}</p><span className="text-[10px] text-slate-500">{alert.status === 'pending' ? 'Chờ xử lý' : alert.status === 'confirmed' ? 'Đã xác nhận rủi ro' : alert.status === 'false_positive' ? 'Cảnh báo nhầm' : 'Đã xác nhận an toàn'}</span></div>
              <p className="mt-1 text-xs text-slate-500">{alert.detail}</p>
              <p className="mt-2 text-[10px] text-slate-400">Phát hiện: {new Date(alert.createdAt).toLocaleString('vi-VN')}</p>
              {alert.reviewNote && <p className="mt-1 text-[11px] text-slate-500">Ghi chú: {alert.reviewNote}</p>}
              {alert.status === 'pending' && <div className="mt-3 grid grid-cols-3 gap-2">
                <button type="button" disabled={reviewingRiskAlert === alert.id} onClick={() => reviewRiskAlert(alert.id, 'confirmed')} className="rounded-lg bg-red-50 px-2 py-2 text-[10px] font-semibold text-red-700 disabled:opacity-50"><ShieldCheck size={13} className="mx-auto mb-1"/>Xác nhận rủi ro</button>
                <button type="button" disabled={reviewingRiskAlert === alert.id} onClick={() => reviewRiskAlert(alert.id, 'false_positive')} className="rounded-lg bg-amber-50 px-2 py-2 text-[10px] font-semibold text-amber-700 disabled:opacity-50"><CircleX size={13} className="mx-auto mb-1"/>Báo nhầm</button>
                <button type="button" disabled={reviewingRiskAlert === alert.id} onClick={() => reviewRiskAlert(alert.id, 'safe')} className="rounded-lg bg-emerald-50 px-2 py-2 text-[10px] font-semibold text-emerald-700 disabled:opacity-50"><CheckCircle2 size={13} className="mx-auto mb-1"/>Giao dịch an toàn</button>
              </div>}
            </div>)}
          </div> : <p className="mt-3 rounded-xl bg-slate-50 p-3 text-xs text-slate-500">Không có cảnh báo trong bộ lọc này. Hãy chạy kiểm tra giao dịch để cập nhật các tín hiệu mới.</p>}
          <p className="mt-3 text-[10px] text-slate-400">Trạng thái do bạn xác minh; SafeSpend không tự kết luận gian lận hoặc khóa giao dịch.</p>
        </div>
        <div className="card">
          <div className="flex items-center justify-between gap-2">
            <h2 className="flex items-center gap-2 font-bold"><Sparkles size={18}/>AI tối ưu phân bổ tài chính</h2>
            <button type="button" onClick={refreshOptimization} disabled={optimizationLoading} className="rounded-lg p-2 text-slate-500 hover:bg-slate-100" title="Tạo lại kế hoạch"><RefreshCw size={16}/></button>
          </div>
          <p className="mt-2 text-xs text-slate-500">Phân bổ thu nhập thành chi phí thiết yếu, linh hoạt, trả nợ, quỹ dự phòng và mục tiêu tiết kiệm. Có thể mô phỏng trước khi lưu ngân sách.</p>
          {optimizationError && <p className="mt-3 rounded-lg bg-red-50 p-2 text-xs text-red-600">{optimizationError}</p>}
          {optimizationResult && <p className="mt-3 rounded-lg bg-emerald-50 p-2 text-xs text-emerald-700">{optimizationResult}</p>}
          {optimization ? <div className="mt-3 space-y-3">
            <div className="grid grid-cols-2 gap-2">
              <div className="rounded-xl bg-slate-50 p-3"><p className="text-[11px] text-slate-500">Thu nhập TB/tháng</p><p className="mt-1 font-bold">{money(optimization.summary.averageMonthlyIncome)}</p></div>
              <div className="rounded-xl bg-emerald-50 p-3"><p className="text-[11px] text-slate-500">Tổng phân bổ</p><p className="mt-1 font-bold text-emerald-700">{money(optimization.summary.plannedTotal)}</p></div>
            </div>
            {optimization.mode === 'expense_based' && <p className="rounded-lg bg-amber-50 p-2 text-[11px] text-amber-700">Chưa có thu nhập lịch sử; kế hoạch đang lấy chi tiêu trung bình làm mốc tham khảo.</p>}
            <div className="space-y-2">
              {optimization.allocation.map((item) => <div key={item.key} className="rounded-xl border border-slate-100 p-3">
                <div className="flex items-center justify-between gap-2"><span className="text-xs font-semibold">{item.label}</span><strong className="text-sm">{money(item.amount)}</strong></div>
                <p className="mt-1 text-[11px] text-slate-500">{item.rationale}</p>
              </div>)}
            </div>
            <div className="rounded-xl bg-slate-50 p-3">
              <p className="text-xs font-semibold">Mô phỏng trước khi xác nhận</p>
              <label className="mt-2 block text-[11px] text-slate-500">Giảm chi tiêu linh hoạt (%)</label>
              <input type="number" min="0" max="80" value={flexibleCut} onChange={(event) => setFlexibleCut(event.target.value)} className="input mt-1 w-full"/>
              <label className="mt-2 block text-[11px] text-slate-500">Giảm chi thiết yếu (%) — nên thận trọng</label>
              <input type="number" min="0" max="30" value={essentialCut} onChange={(event) => setEssentialCut(event.target.value)} className="input mt-1 w-full"/>
              <label className="mt-2 block text-[11px] text-slate-500">Trả nợ thêm mỗi tháng (VND)</label>
              <input type="number" min="0" value={extraDebtPayment} onChange={(event) => setExtraDebtPayment(event.target.value)} className="input mt-1 w-full"/>
              <label className="mt-2 block text-[11px] text-slate-500">Thời gian mô phỏng</label>
              <select value={optimizationMonths} onChange={(event) => setOptimizationMonths(event.target.value)} className="input mt-1 w-full"><option value={1}>1 tháng</option><option value={3}>3 tháng</option><option value={6}>6 tháng</option><option value={12}>12 tháng</option></select>
              <button type="button" onClick={simulateOptimization} disabled={optimizationScenarioLoading} className="btn-secondary mt-3 w-full">{optimizationScenarioLoading ? 'Đang mô phỏng…' : 'Mô phỏng phương án'}</button>
              {optimizationScenario && <div className="mt-3 rounded-xl border border-slate-200 bg-white p-3 text-xs">
                <p className="font-semibold">Kết quả sau {optimizationMonths} tháng</p>
                <p className="mt-2">Tiết kiệm từ điều chỉnh chi tiêu/tháng: <strong>{money(optimizationScenario.results.monthlySavingsFromCuts)}</strong></p>
                <p>Dòng tiền ròng sau trả nợ thêm/tháng: <strong>{money(optimizationScenario.results.monthlyNetAfterExtraDebt)}</strong></p>
                <p>Số dư dự kiến: <strong>{money(optimizationScenario.results.projectedBalance)}</strong></p>
                <p>Dư nợ ước tính còn lại: <strong>{money(optimizationScenario.results.estimatedDebtAfterPeriod)}</strong></p>
                <p className={optimizationScenario.results.risk === 'critical' ? 'mt-2 font-semibold text-red-600' : optimizationScenario.results.risk === 'warning' ? 'mt-2 font-semibold text-amber-600' : 'mt-2 font-semibold text-emerald-700'}>{optimizationScenario.results.risk === 'critical' ? 'Có nguy cơ số dư âm' : optimizationScenario.results.risk === 'warning' ? 'Cần kiểm tra khả năng dành tiền cho mục tiêu' : 'Kịch bản có số dư dự kiến dương'}</p>
                <p className="mt-2 text-slate-500">{optimizationScenario.disclaimer}</p>
              </div>}
            </div>
            <div className="rounded-xl border border-emerald-100 p-3">
              <p className="text-xs font-semibold">Ngân sách theo danh mục</p>
              {optimization.categoryAllocations.length ? optimization.categoryAllocations.slice(0, 8).map((item) => <div key={item.categoryId} className="mt-2 flex justify-between gap-2 text-xs"><span>{item.category}</span><strong>{money(item.recommendedAmount)}</strong></div>) : <p className="mt-2 text-xs text-slate-500">Chưa đủ dữ liệu danh mục để tạo ngân sách.</p>}
              <button type="button" onClick={applyOptimization} disabled={optimizationApplying || !optimization.categoryAllocations.length} className="btn-primary mt-3 w-full disabled:opacity-50">{optimizationApplying ? 'Đang lưu…' : 'Xác nhận và lưu ngân sách'}</button>
              <p className="mt-2 text-[10px] text-slate-500">Chỉ lưu hạn mức ngân sách cho các danh mục có dữ liệu; không chuyển tiền, trả nợ hoặc góp mục tiêu tự động.</p>
            </div>
            {optimization.recommendations.map((item, index) => <p key={index} className="text-xs text-slate-600">• {item}</p>)}
            <p className="text-[10px] leading-4 text-slate-400">{optimization.disclaimer}</p>
            {optimization.dataQuality.truncated && <p className="text-[10px] text-amber-600">Dữ liệu lịch sử đã chạm giới hạn truy vấn.</p>}
          </div> : !optimizationError && <p className="mt-3 text-xs text-slate-400">Đang tính kế hoạch phân bổ…</p>}
        </div>
        <div className="card">
          <h2 className="flex items-center gap-2 font-bold"><Sparkles size={18}/>AI Agent chủ động</h2>
          <p className="mt-2 text-xs text-slate-500">Tự rà soát dữ liệu đã ghi nhận để tìm dấu hiệu cần chú ý. AI không tự sửa hoặc xóa giao dịch.</p>
          {agentError ? <p className="mt-3 text-sm text-red-600">{agentError}</p> : agentInsights ? <div className="mt-3 space-y-2">
            <div className="grid grid-cols-2 gap-2"><div className="rounded-xl bg-slate-50 p-2"><p className="text-[11px] text-slate-500">Số dư VND</p><p className="font-bold">{money(agentInsights.currentBalanceVnd)}</p></div><div className="rounded-xl bg-slate-50 p-2"><p className="text-[11px] text-slate-500">Nợ phải trả</p><p className="font-bold">{money(agentInsights.outstandingPayableDebt)}</p></div></div>
            {agentInsights.insights.length ? agentInsights.insights.slice(0, 6).map((item) => <div key={item.id} className="rounded-xl border border-slate-100 p-3">
              <p className="text-xs font-semibold">{item.type === 'critical' ? '🔴' : item.type === 'warning' ? '🟠' : '🔎'} {item.title}</p>
              <p className="mt-1 text-xs text-slate-500">{item.detail}</p>
              <p className="mt-2 text-xs text-emerald-700">{item.recommendation}</p>
            </div>) : <p className="rounded-xl bg-emerald-50 p-3 text-xs text-emerald-700">Chưa phát hiện dấu hiệu cần chú ý từ dữ liệu hiện có.</p>}
            {agentInsights.dataQuality?.truncated && <p className="text-[11px] text-amber-600">Dữ liệu phân tích đã chạm giới hạn truy vấn.</p>}
          </div> : <p className="mt-3 text-xs text-slate-400">Đang rà soát dữ liệu…</p>}
        </div>
        <div className="card">
          <h2 className="font-bold">Mô phỏng tài chính</h2>
          <p className="mt-2 text-xs text-slate-500">Thử xem tài chính thay đổi thế nào nếu thu nhập hoặc chi tiêu thay đổi.</p>
          <label className="mt-3 block text-xs font-medium text-slate-600">Thu nhập mỗi tháng thay đổi (%)</label>
          <input type="number" min="-100" max="300" value={incomeChange} onChange={(event) => setIncomeChange(event.target.value)} className="input mt-1"/>
          <label className="mt-3 block text-xs font-medium text-slate-600">Chi tiêu mỗi tháng thay đổi (%)</label>
          <input type="number" min="-90" max="300" value={expenseChange} onChange={(event) => setExpenseChange(event.target.value)} className="input mt-1"/>
          <label className="mt-3 block text-xs font-medium text-slate-600">Thời gian mô phỏng</label>
          <select value={scenarioMonths} onChange={(event) => setScenarioMonths(event.target.value)} className="input mt-1"><option value={1}>1 tháng</option><option value={3}>3 tháng</option><option value={6}>6 tháng</option><option value={12}>12 tháng</option></select>
          <button type="button" onClick={simulateScenario} disabled={scenarioLoading} className="btn-primary mt-3 w-full">{scenarioLoading ? 'Đang tính toán…' : 'Chạy mô phỏng'}</button>
          {scenario && <div className="mt-3 rounded-xl bg-slate-50 p-3 text-xs">
            <p className="font-semibold">Kết quả sau {scenarioMonths} tháng</p>
            <p className="mt-2">Số dư dự kiến: <strong>{money(scenario.projectedBalance)}</strong></p>
            <p>Thu chi ròng/tháng: <strong>{money(scenario.monthlyNet)}</strong></p>
            <p className={scenario.risk === 'critical' ? 'mt-2 font-semibold text-red-600' : scenario.risk === 'warning' ? 'mt-2 font-semibold text-amber-600' : 'mt-2 font-semibold text-emerald-700'}>{scenario.risk === 'critical' ? 'Rủi ro: số dư dự kiến âm' : scenario.risk === 'warning' ? 'Cần chú ý: dòng tiền có thể không đủ cho mục tiêu tiết kiệm' : 'Dòng tiền dự kiến đang ổn định'}</p>
            <p className="mt-2 text-slate-500">{scenario.disclaimer}</p>
          </div>}
        </div>
        <div className="card"><h2 className="flex items-center gap-2 font-bold"><Upload size={18}/>OCR hóa đơn</h2><p className="mt-2 text-sm text-slate-500">Tải ảnh hóa đơn để trích xuất nội dung.</p><label className="btn-secondary mt-4 w-full cursor-pointer"><Upload size={17}/>Chọn ảnh<input type="file" accept="image/*" className="hidden" onChange={scan}/></label>{ocr && <p className="mt-3 rounded-xl bg-slate-50 p-3 text-xs text-slate-600">{ocr}</p>}</div>
        <div className="card"><h2 className="flex items-center gap-2 font-bold"><RefreshCw size={17}/>Gợi ý sử dụng</h2><p className="mt-2 text-xs leading-5 text-slate-500">Hãy ghi chép giao dịch thường xuyên để AI có dữ liệu phân tích tốt hơn. AI chỉ đưa ra gợi ý tham khảo, không tự động thực hiện giao dịch.</p></div>
      </div>
    </div>
  </div>;
}
