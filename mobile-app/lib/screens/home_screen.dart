import 'package:flutter/material.dart';
import 'package:intl/intl.dart';
import 'package:provider/provider.dart';
import '../providers/app_provider.dart';

class HomeScreen extends StatefulWidget {
  const HomeScreen({super.key});

  @override
  State<HomeScreen> createState() => _HomeScreenState();
}

class _HomeScreenState extends State<HomeScreen> {
  int tab = 0;
  Map<String, dynamic>? dashboard;
  List<dynamic> transactions = [];
  List<dynamic> wallets = [];

  @override
  void initState() {
    super.initState();
    load();
  }

  Future<void> load() async {
    final provider = context.read<AppProvider>();
    try {
      final results = await Future.wait([provider.api.dashboard(), provider.api.transactions(), provider.api.wallets()]);
      setState(() {
        dashboard = results[0] as Map<String, dynamic>;
        transactions = results[1] as List<dynamic>;
        wallets = results[2] as List<dynamic>;
      });
    } catch (_) {}
  }

  String money(dynamic value) => NumberFormat.currency(locale: 'vi_VN', symbol: 'đ', decimalDigits: 0).format(value ?? 0);

  @override
  Widget build(BuildContext context) {
    final provider = context.watch<AppProvider>();
    final pages = [
      dashboard == null
          ? const Center(child: CircularProgressIndicator())
          : RefreshIndicator(
              onRefresh: load,
              child: ListView(
                padding: const EdgeInsets.all(16),
                children: [
                  Text('Tổng quan', style: Theme.of(context).textTheme.headlineSmall?.copyWith(fontWeight: FontWeight.bold)),
                  const SizedBox(height: 16),
                  _balanceCard('Tổng số dư', dashboard!['balance']),
                  const SizedBox(height: 12),
                  Row(children: [
                    Expanded(child: _statCard('Thu nhập', dashboard!['income'], Colors.green)),
                    const SizedBox(width: 12),
                    Expanded(child: _statCard('Chi tiêu', dashboard!['expense'], Colors.red)),
                  ]),
                  const SizedBox(height: 20),
                  Text('Giao dịch gần đây', style: Theme.of(context).textTheme.titleMedium?.copyWith(fontWeight: FontWeight.bold)),
                  const SizedBox(height: 8),
                  ...transactions.take(8).map((item) => Card(
                        child: ListTile(
                          title: Text(item['merchant'] ?? item['note'] ?? item['category']?['name'] ?? 'Giao dịch'),
                          subtitle: Text(item['category']?['name'] ?? 'Chưa phân loại'),
                          trailing: Text(
                            '${item['type'] == 'income' ? '+' : '-'}${money(item['amount'])}',
                            style: TextStyle(
                              color: item['type'] == 'income' ? Colors.green : Colors.red,
                              fontWeight: FontWeight.bold,
                            ),
                          ),
                        ),
                      )),
                ],
              ),
            ),
      transactionsView(),
      walletsView(),
      chatView(),
    ];
    return Scaffold(
      appBar: AppBar(
        title: const Text('SafeSpend'),
        actions: [IconButton(onPressed: () => provider.logout(), icon: const Icon(Icons.logout))],
      ),
      body: pages[tab],
      floatingActionButton: tab == 1 ? FloatingActionButton(onPressed: () => showTransactionSheet(context), child: const Icon(Icons.add)) : null,
      bottomNavigationBar: NavigationBar(
        selectedIndex: tab,
        onDestinationSelected: (value) => setState(() => tab = value),
        destinations: const [
          NavigationDestination(icon: Icon(Icons.dashboard_outlined), label: 'Tổng quan'),
          NavigationDestination(icon: Icon(Icons.swap_horiz), label: 'Giao dịch'),
          NavigationDestination(icon: Icon(Icons.account_balance_wallet_outlined), label: 'Ví'),
          NavigationDestination(icon: Icon(Icons.smart_toy_outlined), label: 'AI'),
        ],
      ),
    );
  }

  Widget _balanceCard(String title, dynamic value) {
    return Card(color: const Color(0xFF047857), child: Padding(padding: const EdgeInsets.all(20), child: Column(crossAxisAlignment: CrossAxisAlignment.start, children: [Text(title, style: const TextStyle(color: Colors.white70)), const SizedBox(height: 8), Text(money(value), style: const TextStyle(color: Colors.white, fontSize: 24, fontWeight: FontWeight.bold))])));
  }

  Widget _statCard(String title, dynamic value, Color color) {
    return Card(child: Padding(padding: const EdgeInsets.all(16), child: Column(crossAxisAlignment: CrossAxisAlignment.start, children: [Text(title, style: const TextStyle(color: Colors.grey)), const SizedBox(height: 8), Text(money(value), style: TextStyle(color: color, fontSize: 18, fontWeight: FontWeight.bold))])));
  }

  Widget transactionsView() {
    return RefreshIndicator(
      onRefresh: load,
      child: ListView(
        padding: const EdgeInsets.all(16),
        children: [Text('Giao dịch', style: Theme.of(context).textTheme.headlineSmall?.copyWith(fontWeight: FontWeight.bold)), const SizedBox(height: 12), ...transactions.map((item) => Card(child: ListTile(title: Text(item['merchant'] ?? item['note'] ?? 'Giao dịch'), subtitle: Text(item['category']?['name'] ?? 'Chưa phân loại'), trailing: Text('${item['type'] == 'income' ? '+' : '-'}${money(item['amount'])}', style: TextStyle(color: item['type'] == 'income' ? Colors.green : Colors.red, fontWeight: FontWeight.bold))))],
      ),
    );
  }

  Widget walletsView() {
    return ListView(padding: const EdgeInsets.all(16), children: [Text('Ví tiền', style: Theme.of(context).textTheme.headlineSmall?.copyWith(fontWeight: FontWeight.bold)), const SizedBox(height: 12), ...wallets.map((wallet) => Card(child: ListTile(leading: const CircleAvatar(child: Icon(Icons.account_balance_wallet)), title: Text(wallet['name']), subtitle: Text(wallet['type']), trailing: Text(money(wallet['balance']), style: const TextStyle(fontWeight: FontWeight.bold))))]);
  }

  Widget chatView() {
    final controller = TextEditingController();
    final messages = <String>[];
    return StatefulBuilder(builder: (context, setChat) {
      Future<void> send() async {
        final question = controller.text.trim();
        if (question.isEmpty) return;
        controller.clear();
        setChat(() => messages.add('Bạn: $question'));
        try {
          final data = await context.read<AppProvider>().api.aiChat(question);
          setChat(() => messages.add('AI: ${data['reply']}'));
        } catch (_) {
          setChat(() => messages.add('AI: Không thể kết nối Ollama.'));
        }
      }
      return Column(children: [
        Expanded(child: ListView(padding: const EdgeInsets.all(16), children: [const Card(child: ListTile(title: Text('SafeSpend AI'), subtitle: Text('Hỏi tôi về ngân sách hoặc thói quen chi tiêu.'))), ...messages.map((message) => Card(child: Padding(padding: const EdgeInsets.all(12), child: Text(message))) )]),
        Padding(padding: const EdgeInsets.all(12), child: Row(children: [Expanded(child: TextField(controller: controller, decoration: const InputDecoration(hintText: 'Nhập câu hỏi...'))), const SizedBox(width: 8), IconButton.filled(onPressed: send, icon: const Icon(Icons.send))]))
      ]);
    });
  }

  Future<void> showTransactionSheet(BuildContext context) async {
    final amount = TextEditingController();
    final note = TextEditingController();
    String type = 'expense';
    final provider = context.read<AppProvider>();
    final categoryData = await provider.api.categories();
    final walletData = await provider.api.wallets();
    if (!mounted) return;
    showModalBottomSheet(context: context, isScrollControlled: true, builder: (_) => StatefulBuilder(builder: (context, setSheet) => Padding(padding: EdgeInsets.only(left: 20, right: 20, top: 20, bottom: MediaQuery.viewInsetsOf(context).bottom + 20), child: Column(mainAxisSize: MainAxisSize.min, crossAxisAlignment: CrossAxisAlignment.stretch, children: [Text('Thêm giao dịch', style: Theme.of(context).textTheme.titleLarge), const SizedBox(height: 12), SegmentedButton<String>(segments: const [ButtonSegment(value:'expense', label: Text('Chi')), ButtonSegment(value:'income', label: Text('Thu'))], selected: {type}, onSelectionChanged: (v) => setSheet(() => type = v.first)), const SizedBox(height: 12), TextField(controller: amount, keyboardType: TextInputType.number, decoration: const InputDecoration(labelText: 'Số tiền')), const SizedBox(height: 12), TextField(controller: note, decoration: const InputDecoration(labelText: 'Ghi chú')), const SizedBox(height: 16), FilledButton(onPressed: () async {try {await provider.api.createTransaction({'walletId':walletData.first['id'],'categoryId':categoryData.firstWhere((c)=>c['type']==type)['id'],'type':type,'amount':num.parse(amount.text),'note':note.text,'date':DateTime.now().toIso8601String(),'aiClassified':false});if(context.mounted)Navigator.pop(context);await load();} catch (_) {}}, child: const Text('Lưu giao dịch'))])));
  }
}
