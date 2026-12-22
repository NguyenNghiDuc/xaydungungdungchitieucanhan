import 'package:flutter/material.dart';
import 'package:provider/provider.dart';
import '../providers/app_provider.dart';

class AuthScreen extends StatefulWidget {
  const AuthScreen({super.key});

  @override
  State<AuthScreen> createState() => _AuthScreenState();
}

class _AuthScreenState extends State<AuthScreen> {
  bool register = false;
  final name = TextEditingController();
  final email = TextEditingController();
  final password = TextEditingController();
  String? error;

  Future<void> submit() async {
    setState(() => error = null);
    try {
      final provider = context.read<AppProvider>();
      if (register) {
        await provider.register(name.text.trim(), email.text.trim(), password.text);
      } else {
        await provider.login(email.text.trim(), password.text);
      }
    } catch (e) {
      setState(() => error = 'Email/mật khẩu không hợp lệ hoặc máy chủ chưa sẵn sàng.');
    }
  }

  @override
  Widget build(BuildContext context) {
    return Scaffold(
      body: SafeArea(
        child: Center(
          child: SingleChildScrollView(
            padding: const EdgeInsets.all(24),
            child: ConstrainedBox(
              constraints: const BoxConstraints(maxWidth: 420),
              child: Card(
                child: Padding(
                  padding: const EdgeInsets.all(24),
                  child: Column(
                    crossAxisAlignment: CrossAxisAlignment.stretch,
                    children: [
                      Text('SafeSpend', style: Theme.of(context).textTheme.headlineMedium?.copyWith(fontWeight: FontWeight.bold, color: const Color(0xFF047857))),
                      const SizedBox(height: 8),
                      Text(register ? 'Tạo tài khoản mới' : 'Đăng nhập tài khoản'),
                      if (register) ...[const SizedBox(height: 16), TextField(controller: name, decoration: const InputDecoration(labelText: 'Họ và tên'))],
                      const SizedBox(height: 16),
                      TextField(controller: email, keyboardType: TextInputType.emailAddress, decoration: const InputDecoration(labelText: 'Email')),
                      const SizedBox(height: 16),
                      TextField(controller: password, obscureText: true, decoration: const InputDecoration(labelText: 'Mật khẩu')),
                      if (error != null) Padding(padding: const EdgeInsets.only(top: 12), child: Text(error!, style: const TextStyle(color: Colors.red))),
                      const SizedBox(height: 20),
                      FilledButton(onPressed: submit, child: Text(register ? 'Đăng ký' : 'Đăng nhập')),
                      TextButton(onPressed: () => setState(() => register = !register), child: Text(register ? 'Đã có tài khoản? Đăng nhập' : 'Chưa có tài khoản? Đăng ký')),
                    ],
                  ),
                ),
              ),
            ),
          ),
        ),
      ),
    );
  }
}
