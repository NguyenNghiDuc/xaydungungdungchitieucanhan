import admin from 'firebase-admin';

let messaging = null;
let initializationAttempted = false;

function getMessaging() {
  if (initializationAttempted) return messaging;
  initializationAttempted = true;
  const { FIREBASE_PROJECT_ID, FIREBASE_CLIENT_EMAIL, FIREBASE_PRIVATE_KEY } = process.env;
  if (!FIREBASE_PROJECT_ID || !FIREBASE_CLIENT_EMAIL || !FIREBASE_PRIVATE_KEY) {
    console.warn('FCM is disabled: Firebase Admin environment variables are missing.');
    return null;
  }
  try {
    const app = admin.apps.length ? admin.app() : admin.initializeApp({
      credential: admin.credential.cert({
        projectId: FIREBASE_PROJECT_ID,
        clientEmail: FIREBASE_CLIENT_EMAIL,
        privateKey: FIREBASE_PRIVATE_KEY.replace(/\\\\n/g, '\\n')
      })
    });
    messaging = app.messaging();
  } catch (error) {
    console.error('Firebase Admin initialization failed:', error.message);
  }
  return messaging;
}

export async function sendPushToUser(prisma, { userId, title, body, data = {} }) {
  const client = getMessaging();
  if (!client) return { sent: 0, skipped: true };
  const devices = await prisma.pushDevice.findMany({ where: { userId }, select: { id: true, token: true } });
  if (!devices.length) return { sent: 0, skipped: false };
  const result = await client.sendEachForMulticast({
    tokens: devices.map((device) => device.token),
    notification: { title, body },
    data: Object.fromEntries(Object.entries(data).map(([key, value]) => [key, String(value)])),
    android: { priority: 'high', notification: { channelId: 'safespend_alerts' } },
    apns: { payload: { aps: { sound: 'default' } } }
  });
  const invalid = [];
  result.responses.forEach((response, index) => {
    const code = response.error?.code;
    if (code === 'messaging/registration-token-not-registered' || code === 'messaging/invalid-registration-token') {
      invalid.push(devices[index].id);
    }
  });
  if (invalid.length) await prisma.pushDevice.deleteMany({ where: { id: { in: invalid } } });
  return { sent: result.successCount, failed: result.failureCount };
}
