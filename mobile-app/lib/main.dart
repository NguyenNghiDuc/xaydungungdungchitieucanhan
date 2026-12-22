import 'package:flutter/material.dart';
import 'package:provider/provider.dart';
import 'providers/app_provider.dart';
import 'screens/auth_screen.dart';
import 'screens/home_screen.dart';

void main() {
  runApp(const SafeSpendApp());
}

class SafeSpendApp extends StatelessWidget {
  const SafeSpendApp({super.key});

  @override
  Widget build(BuildContext context) {
    return ChangeNotifierProvider(
      create: (_) => AppProvider()..restoreSession(),
      child: Consumer<AppProvider>(
        builder: (_, provider, __) => MaterialApp(
          title: 'SafeSpend',
          debugShowCheckedModeBanner: false,
          theme: ThemeData(
            useMaterial3: true,
            colorScheme: ColorScheme.fromSeed(seedColor: const Color(0xFF059669)),
            scaffoldBackgroundColor: const Color(0xFFF4F7F5),
            inputDecorationTheme: const InputDecorationTheme(
              border: OutlineInputBorder(borderRadius: BorderRadius.all(Radius.circular(12))),
            ),
          ),
          home: provider.loading
              ? const Scaffold(body: Center(child: CircularProgressIndicator()))
              : provider.token == null
                  ? const AuthScreen()
                  : const HomeScreen(),
        ),
      ),
    );
  }
}
