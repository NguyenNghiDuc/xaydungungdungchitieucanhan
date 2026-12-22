import 'package:flutter/foundation.dart';
import 'package:dio/dio.dart';
import 'package:flutter_secure_storage/flutter_secure_storage.dart';
import '../services/api_service.dart';
import '../services/push_notification_service.dart';

class AppProvider extends ChangeNotifier {
  final _storage = const FlutterSecureStorage();
  String? token;
  String? refreshToken;
  Map<String, dynamic>? user;
  bool loading = true;

  Future<void> restoreSession() async {
    token = await _storage.read(key: 'token');
    refreshToken = await _storage.read(key: 'refreshToken');
    if (token != null) {
      try {
        user = await api.me();
      } on DioException catch (error) {
        if (error.response?.statusCode == 401 || error.response?.statusCode == 403) {
          await _storage.delete(key: 'token');
          await _storage.delete(key: 'refreshToken');
          token = null;
          refreshToken = null;
        }
      }
    }
    if (token != null) await PushNotificationService.instance.initialize(api);
    loading = false;
    notifyListeners();
  }

  Future<void> login(String email, String password) async {
    final data = await ApiService().login(email, password);
    token = data['token'];
    refreshToken = data['refreshToken'];
    user = Map<String, dynamic>.from(data['user']);
    await _storage.write(key: 'token', value: token);
    await _storage.write(key: 'refreshToken', value: refreshToken);
    await PushNotificationService.instance.initialize(api);
    notifyListeners();
  }

  Future<void> register(String name, String email, String password) async {
    final data = await ApiService().register(name, email, password);
    token = data['token'];
    refreshToken = data['refreshToken'];
    user = Map<String, dynamic>.from(data['user']);
    await _storage.write(key: 'token', value: token);
    await _storage.write(key: 'refreshToken', value: refreshToken);
    await PushNotificationService.instance.initialize(api);
    notifyListeners();
  }

  Future<void> logout() async {
    try {
      await PushNotificationService.instance.unregister(api);
      if (token != null) await api.logout();
    } catch (_) {}
    await _storage.delete(key: 'token');
    await _storage.delete(key: 'refreshToken');
    token = null;
    refreshToken = null;
    user = null;
    notifyListeners();
  }

  Future<void> updateTokens(String access, String refresh) async {
    token = access;
    refreshToken = refresh;
    await _storage.write(key: 'token', value: access);
    await _storage.write(key: 'refreshToken', value: refresh);
    notifyListeners();
  }

  ApiService get api => ApiService(token: token, onTokensRefreshed: updateTokens);
}
