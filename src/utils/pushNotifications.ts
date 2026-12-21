/**
 * Client-side Web Push Notification Helpers
 */

export interface PushSupportInfo {
  supported: boolean;
  isIos: boolean;
  isStandalone: boolean;
  needsIosInstall: boolean;
  permission: NotificationPermission | 'unsupported';
}

export function getVapidPublicKey(): string {
  return (import.meta.env.VITE_VAPID_PUBLIC_KEY || '').trim();
}

export function getPushSupportInfo(): PushSupportInfo {
  const hasWindow = typeof window !== 'undefined';
  const ua = hasWindow ? window.navigator.userAgent || '' : '';
  const isIos = /iphone|ipad|ipod/i.test(ua);
  const isStandalone =
    hasWindow &&
    (window.matchMedia('(display-mode: standalone)').matches ||
      (window.navigator as unknown as { standalone?: boolean }).standalone === true);

  const supported =
    hasWindow &&
    'serviceWorker' in navigator &&
    'PushManager' in window &&
    'Notification' in window;

  return {
    supported,
    isIos,
    isStandalone,
    needsIosInstall: isIos && !isStandalone,
    permission: hasWindow && 'Notification' in window ? Notification.permission : 'unsupported',
  };
}

/**
 * Convert a base64url VAPID public key string into a Uint8Array for PushManager.subscribe().
 */
export function urlBase64ToUint8Array(base64String: string): Uint8Array<ArrayBuffer> {
  const padding = '='.repeat((4 - (base64String.length % 4)) % 4);
  const base64 = (base64String + padding).replace(/-/g, '+').replace(/_/g, '/');
  const rawData = atob(base64);
  const buffer = new ArrayBuffer(rawData.length);
  const outputArray = new Uint8Array(buffer);
  for (let i = 0; i < rawData.length; ++i) {
    outputArray[i] = rawData.charCodeAt(i);
  }
  return outputArray;
}

/**
 * Extract endpoint + encryption keys from a PushSubscription object.
 */
export function serializePushSubscription(sub: PushSubscription): {
  endpoint: string;
  p256dh: string;
  auth: string;
} {
  const json = sub.toJSON();
  const p256dh = json.keys?.p256dh || '';
  const auth = json.keys?.auth || '';
  if (!sub.endpoint || !p256dh || !auth) {
    throw new Error('Browser returned an incomplete push subscription.');
  }
  return {
    endpoint: sub.endpoint,
    p256dh,
    auth,
  };
}

export async function getActivePushSubscription(): Promise<PushSubscription | null> {
  if (!getPushSupportInfo().supported) return null;
  const reg = await navigator.serviceWorker.getRegistration('/sw.js');
  if (!reg) {
    const readyReg = await navigator.serviceWorker.ready;
    return readyReg.pushManager.getSubscription();
  }
  return reg.pushManager.getSubscription();
}

export async function subscribeBrowserToPush(): Promise<PushSubscription> {
  const vapidKey = getVapidPublicKey();
  if (!vapidKey) {
    throw new Error('Push notifications are not configured yet (missing VAPID public key).');
  }

  const permission = await Notification.requestPermission();
  if (permission !== 'granted') {
    throw new Error('Notification permission was denied. Enable it in your browser site settings.');
  }

  const reg =
    (await navigator.serviceWorker.getRegistration('/sw.js')) ||
    (await navigator.serviceWorker.register('/sw.js'));
  await navigator.serviceWorker.ready;

  const existing = await reg.pushManager.getSubscription();
  if (existing) return existing;

  return reg.pushManager.subscribe({
    userVisibleOnly: true,
    applicationServerKey: urlBase64ToUint8Array(vapidKey),
  });
}

export async function unsubscribeBrowserFromPush(): Promise<string | null> {
  const existing = await getActivePushSubscription();
  if (!existing) return null;
  const endpoint = existing.endpoint;
  await existing.unsubscribe();
  return endpoint;
}

/**
 * Safely parse deep-link query params (`?group=<id>&tab=<tab>`) from a URL search string.
 */
export function parsePushDeepLink(search: string): {
  groupId: string | null;
  tab: 'expenses' | 'settlements' | 'analytics' | 'roommates' | null;
} {
  const params = new URLSearchParams(search);
  const groupId = params.get('group');
  const rawTab = params.get('tab');
  const validTabs = ['expenses', 'settlements', 'analytics', 'roommates'] as const;
  const tab = validTabs.includes(rawTab as (typeof validTabs)[number])
    ? (rawTab as (typeof validTabs)[number])
    : null;
  return { groupId, tab };
}
