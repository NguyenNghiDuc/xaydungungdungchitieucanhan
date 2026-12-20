import 'package:firebase_core/firebase_core.dart';
import 'package:firebase_messaging/firebase_messaging.dart';
import 'package:flutter/foundation.dart';
import 'package:flutter_local_notifications/flutter_local_notifications.dart';

import 'api_service.dart';

class PushNotificationService {
  PushNotificationService._();
  static final instance = PushNotificationService._();

  final FlutterLocalNotificationsPlugin _local = FlutterLocalNotificationsPlugin();
  bool _initialized = false;
  String? _registeredToken;

  static const AndroidNotificationChannel _channel = AndroidNotificationChannel(
    'safespend_alerts',
    'Cảnh báo tài chính',
    description: 'Thông báo số dư ví, ngân sách và chi tiêu bất thường',
    importance: Importance.high,
  );

  Future<void> initialize(ApiService api) async {
    if (_initialized || kIsWeb || (defaultTargetPlatform != TargetPlatform.android && defaultTargetPlatform != TargetPlatform.iOS)) return;
    try {
      if (Firebase.apps.isEmpty) await Firebase.initializeApp();
      final messaging = FirebaseMessaging.instance;
      final permission = await messaging.requestPermission(alert: true, badge: true, sound: true);
      if (permission.authorizationStatus == AuthorizationStatus.denied) return;

      const initialization = InitializationSettings(
        android: AndroidInitializationSettings('@mipmap/ic_launcher'),
        iOS: DarwinInitializationSettings(),
      );
      await _local.initialize(initialization);
      await _local.resolvePlatformSpecificImplementation<AndroidFlutterLocalNotificationsPlugin>()
          ?.createNotificationChannel(_channel);

      FirebaseMessaging.onMessage.listen((message) async {
        final notification = message.notification;
        if (notification == null) return;
        await _local.show(
          notification.hashCode,
          notification.title ?? 'SafeSpend',
          notification.body ?? '',
          const NotificationDetails(
            android: AndroidNotificationDetails(
              'safespend_alerts',
              'Cảnh báo tài chính',
              channelDescription: 'Thông báo số dư ví, ngân sách và chi tiêu bất thường',
              importance: Importance.high,
              priority: Priority.high,
            ),
            iOS: DarwinNotificationDetails(),
          ),
        );
      });
      FirebaseMessaging.onTokenRefresh.listen((token) => _register(api, token));
      final token = await messaging.getToken();
      if (token != null) await _register(api, token);
      _initialized = true;
    } catch (error) {
      // Firebase platform files are installed by the app owner; keep sign-in usable until configured.
      debugPrint('SafeSpend push notifications unavailable: $error');
    }
  }

  Future<void> _register(ApiService api, String token) async {
    final platform = defaultTargetPlatform == TargetPlatform.iOS ? 'ios' : 'android';
    await api.registerPushDevice(token, platform);
    _registeredToken = token;
  }

  Future<void> unregister(ApiService api) async {
    final token = _registeredToken;
    if (token == null) return;
    try {
      await api.unregisterPushDevice(token);
    } catch (error) {
      debugPrint('Could not unregister SafeSpend push token: $error');
    }
    _registeredToken = null;
  }
}
