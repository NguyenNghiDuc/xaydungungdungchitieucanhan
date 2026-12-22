import 'package:dio/dio.dart';
import 'package:flutter_secure_storage/flutter_secure_storage.dart';

class ApiService {
  static Future<Map<String, String>>? _refreshing;

  ApiService({String? token, this.onTokensRefreshed})
      : dio = Dio(BaseOptions(
          baseUrl: const String.fromEnvironment(
            'API_URL',
            defaultValue: 'http://10.0.2.2:4000/api',
          ),
          headers: token == null ? null : {'Authorization': 'Bearer $token'},
        )) {
    dio.interceptors.add(InterceptorsWrapper(onError: (error, handler) async {
      final options = error.requestOptions;
      final refresh = await _storage.read(key: 'refreshToken');
      if (error.response?.statusCode != 401 ||
          options.headers['Authorization'] == null ||
          options.extra['retried'] == true ||
          options.path.endsWith('/auth/refresh') ||
          refresh == null) {
        return handler.next(error);
      }
      options.extra['retried'] = true;
      try {
        final tokens = await _rotateRefreshToken(refresh);
        final newAccess = tokens['accessToken']!;
        await onTokensRefreshed?.call(newAccess, tokens['refreshToken']!);
        options.headers['Authorization'] = 'Bearer $newAccess';
        final retried = await dio.fetch<dynamic>(options);
        handler.resolve(retried);
      } catch (refreshError) {
        handler.reject(refreshError is DioException ? refreshError : error);
      }
    }));
  }

  static const _storage = FlutterSecureStorage();
  final Dio dio;
  final Future<void> Function(String accessToken, String refreshToken)? onTokensRefreshed;

  Future<Map<String, String>> _rotateRefreshToken(String refreshToken) async {
    final activeRequest = _refreshing;
    if (activeRequest != null) return activeRequest;

    final request = Dio(BaseOptions(baseUrl: dio.options.baseUrl))
        .post('/auth/refresh', data: {'refreshToken': refreshToken})
        .then((response) => <String, String>{
              'accessToken': response.data['accessToken'] as String,
              'refreshToken': response.data['refreshToken'] as String,
            });
    _refreshing = request;
    try {
      return await request;
    } finally {
      _refreshing = null;
    }
  }

  Future<void> registerPushDevice(String token, String platform) async {
    await dio.post('/push/devices', data: {'token': token, 'platform': platform});
  }

  Future<void> unregisterPushDevice(String token) async {
    await dio.delete('/push/devices', data: {'token': token});
  }

  Future<void> logout() async {
    await dio.post('/auth/logout');
  }

  Future<Map<String, dynamic>> me() async {
    final response = await dio.get('/auth/me');
    return Map<String, dynamic>.from(response.data);
  }

  Future<Map<String, dynamic>> login(String email, String password) async {
    final response = await dio.post('/auth/login', data: {'email': email, 'password': password});
    return Map<String, dynamic>.from(response.data);
  }

  Future<Map<String, dynamic>> register(String name, String email, String password) async {
    final response = await dio.post('/auth/register', data: {'name': name, 'email': email, 'password': password});
    return Map<String, dynamic>.from(response.data);
  }

  Future<Map<String, dynamic>> dashboard() async {
    final response = await dio.get('/dashboard');
    return Map<String, dynamic>.from(response.data);
  }

  Future<List<dynamic>> transactions() async {
    final response = await dio.get('/transactions');
    return response.data as List<dynamic>;
  }

  Future<List<dynamic>> wallets() async {
    final response = await dio.get('/wallets');
    return response.data as List<dynamic>;
  }

  Future<List<dynamic>> categories() async {
    final response = await dio.get('/categories');
    return response.data as List<dynamic>;
  }

  Future<void> createTransaction(Map<String, dynamic> data) async {
    await dio.post('/transactions', data: data);
  }

  Future<Map<String, dynamic>> aiChat(String message) async {
    final response = await dio.post('/ai/chat', data: {'message': message});
    return Map<String, dynamic>.from(response.data);
  }

  Future<List<dynamic>> goals() async => (await dio.get('/goals')).data as List<dynamic>;

  Future<List<dynamic>> notifications() async => (await dio.get('/notifications')).data as List<dynamic>;

  Future<Map<String, dynamic>> debts() async =>
      Map<String, dynamic>.from((await dio.get('/debts')).data);

  Future<Map<String, dynamic>> settings() async =>
      Map<String, dynamic>.from((await dio.get('/settings')).data);

  Future<void> transfer(String fromWalletId, String toWalletId, num amount) async {
    await dio.post('/wallets/transfers', data: {
      'fromWalletId': fromWalletId,
      'toWalletId': toWalletId,
      'amount': amount,
    });
  }
}
