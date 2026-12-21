import { useCallback, useEffect, useRef, useState } from 'react';
import { Bot, Send, Upload, TrendingUp, Plus, MessageSquare, Trash2, Sparkles, RefreshCw, ShieldCheck, CheckCircle2, CircleX, Search, X, Menu, Copy } from 'lucide-react';
import { api } from '../services/api';

const money = (value) => new Intl.NumberFormat('vi-VN').format(Number(value || 0)) + ' ₫';
const suggestions = [
  'Phân tích tình hình tài chính của tôi trong thời gian gần đây.',
  'Tôi nên cắt giảm khoản chi nào để tiết kiệm hiệu quả hơn?',
  'Hãy giúp tôi lập kế hoạch tiết kiệm trong 3 tháng tới.',
  'Đánh giá các khoản nợ và đề xuất thứ tự thanh toán.'
];

const statusMessage = (status) => {
  const messages = {
    ollama_unavailable: 'Không kết nối được Ollama. Kiểm tra container ollama đang chạy.',
    model_loading: 'Model AI đang được tải hoặc khởi động. Hãy đợi một chút rồi thử lại.',
    model_not_found: 'Chưa tải model AI. Hãy chạy: docker compose run --rm ollama-model-init',
    internal_error: 'Máy chủ không đọc được trạng thái AI. Vui lòng thử lại.',
  };
  return messages[status?.state] || status?.message || 'Chưa xác định được trạng thái AI.';
};

export default function AIChat() {
  const [messages, setMessages] = useState([{ role: 'assistant', text: 'Xin chào! Tôi là SafeSpend AI. Tôi có thể phân tích thu chi, ngân sách, mục tiêu tiết kiệm và các khoản nợ dựa trên dữ liệu tài khoản của bạn.' }]);
  const [text, setText] = useState('');
  const [historySearch, setHistorySearch] = useState('');
  const [historyOpen, setHistoryOpen] = useState(false);
  const [lastQuestion, setLastQuestion] = useState('');
  const [analysis, setAnalysis] = useState(null);
  const [analysisError, setAnalysisError] = useState('');
  const [aiStatus, setAiStatus] = useState(null);
  const [checkingAi, setCheckingAi] = useState(false);
  const aiAvailable = aiStatus?.available === true;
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

  const checkAiStatus = useCallback(async () => {
    setCheckingAi(true);
    try {
      const { data } = await api.get('/ai/status', { timeout: 12000 });
      setAiStatus(data);
    } catch (error) {
      setAiStatus({
        available: false, reachable: false, state: 'ollama_unavailable',
        code: error.response?.data?.code || 'OLLAMA_UNAVAILABLE',
        message: error.response?.data?.message || 'Không thể kiểm tra trạng thái SafeSpend AI.'
      });
    } finally {
      setCheckingAi(false);
    }
  }, []);

  const loadConversations = useCallback(async () => {
    try {
      const { data } = await api.get('/ai/conversations');
      setConversations(data);
    } catch { setPageError('Không thể tải lịch sử trò chuyện.'); }
  }, []);

  useEffect(() => {
    api.get('/ai/analysis').then(({ data }) => setAnalysis(data)).catch((error) => setAnalysisError(error.response?.data?.message || 'Không thể tải phân tích'));
    checkAiStatus();
    loadConversations();
    api.get('/ai/agent/insights').then(({ data }) => setAgentInsights(data)).catch((error) => setAgentError(error.response?.data?.message || 'Không thể tải cảnh báo AI'));
    api.get('/ai/agent/weekly-plan').then(({ data }) => setWeeklyPlan(data)).catch((error) => setWeeklyPlanError(error.response?.data?.message || 'Không thể tạo kế hoạch tuần'));
    api.get('/ai/agent/savings-opportunities').then(({ data }) => setSavingsAnalysis(data)).catch((error) => setSavingsAnalysisError(error.response?.data?.message || 'Không thể phân tích cơ hội tiết kiệm'));
    api.get('/ai/agent/monthly-budget-plan').then(({ data }) => setMonthlyBudgetPlan(data)).catch((error) => setMonthlyBudgetError(error.response?.data?.message || 'Không thể lập ngân sách tháng'));
    api.get('/ai/agent/cashflow-risk').then(({ data }) => setCashflowRisk(data)).catch((error) => setCashflowRiskError(error.response?.data?.message || 'Không thể dự báo dòng tiền'));
    api.get('/ai/agent/financial-optimization').then(({ data }) => setOptimization(data)).catch((error) => setOptimizationError(error.response?.data?.message || 'Không thể tối ưu phân bổ tài chính'));
    api.get('/ai/agent/fraud-detection').then(({ data }) => { setFraudAnalysis(data); return loadRiskAlerts(); }).catch((error) => setFraudError(error.response?.data?.message || 'Không thể kiểm tra giao dịch đáng ngờ'));
  }, [checkAiStatus, loadConversations]);

  useEffect(() => {
    end.current?.scrollIntoView({ behavior: 'smooth' });
  }, [messages]);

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
    setLastQuestion(question);
    setHistoryOpen(false);
    setMessages((items) => [...items, { role: 'user', text: question }]);
    setSending(true); setPageError('');
    try {
      const { data } = await api.post('/ai/chat', { message: question, ...(conversationId ? { conversationId } : {}) });
      setConversationId(data.conversationId);
      setMessages((items) => [...items, { role: 'assistant', text: data.reply }]);
      await loadConversations();
      checkAiStatus();
    } catch (error) {
      const detail = error.response?.data;
      const message = detail?.message || (error.code === 'ECONNABORTED'
        ? 'Yêu cầu AI quá thời gian chờ. Model có thể đang khởi động; hãy thử lại.'
        : 'Không thể kết nối AI hoặc máy chủ.');
      setMessages((items) => [...items, { role: 'assistant', text: message }]);
      if (detail?.code?.startsWith('OLLAMA_')) checkAiStatus();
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

  return <div className="min-w-0 space-y-5">
    <header className="flex flex-wrap items-center justify-between gap-4 rounded-3xl border border-emerald-100 bg-gradient-to-br from-[#073f32] via-[#0b5542] to-[#127052] p-5 text-white shadow-lg shadow-emerald-950/10 sm:p-7">
      <div className="flex items-center gap-4">
        <div className="grid h-14 w-14 place-items-center rounded-2xl border border-white/15 bg-white/10 shadow-inner"><Bot size={28}/></div>
        <div><p className="text-[11px] font-bold uppercase tracking-[.2em] text-emerald-100/70">Personal finance intelligence</p><h1 className="mt-1 text-2xl font-extrabold tracking-tight sm:text-3xl">SafeSpend AI</h1><p className="mt-1 text-sm text-emerald-50/75">Trợ lý tài chính riêng, phân tích trên dữ liệu tài khoản của bạn.</p></div>
      </div>
      <div className="flex flex-wrap items-center gap-2">
        <div className="flex items-center gap-2 rounded-full border border-white/15 bg-white/10 px-3 py-2 text-xs font-semibold">
          <span className={`h-2 w-2 rounded-full ${aiAvailable ? 'bg-emerald-300 shadow-[0_0_10px_rgba(110,231,183,.8)]' : aiStatus?.state === 'model_loading' ? 'animate-pulse bg-sky-300' : 'bg-amber-300'}`}/>
          {aiStatus === null ? 'Đang kiểm tra AI…' : aiAvailable ? 'Model AI sẵn sàng' : aiStatus.state === 'model_loading' ? 'Model đang khởi động' : aiStatus.state === 'model_not_found' ? 'Chưa tải model' : aiStatus.state === 'ollama_unavailable' ? 'Ollama ngoại tuyến' : 'AI tạm thời không khả dụng'}
        </div>
        <button type="button" onClick={checkAiStatus} disabled={checkingAi} className="inline-flex items-center gap-1.5 rounded-full border border-white/20 bg-white/10 px-3 py-2 text-xs font-semibold transition hover:bg-white/20 disabled:opacity-50">
          <RefreshCw size={13} className={checkingAi ? 'animate-spin' : ''}/>Thử kết nối lại
        </button>
      </div>
    </header>
    {!aiAvailable && <div className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-amber-200 bg-amber-50 p-3 text-sm text-amber-900">
      <p>{aiStatus === null ? 'Đang kiểm tra dịch vụ AI…' : statusMessage(aiStatus)}</p>
      {aiStatus?.code === 'OLLAMA_MODEL_NOT_FOUND' && <code className="rounded bg-white/70 px-2 py-1 text-xs">docker compose run --rm ollama-model-init</code>}
    </div>}
    {pageError && <p className="rounded-xl border border-red-100 bg-red-50 p-3 text-sm text-red-700">{pageError}</p>}
    <div className="grid min-w-0 gap-5 lg:grid-cols-[250px_minmax(0,1fr)]">