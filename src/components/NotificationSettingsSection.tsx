import React, { useEffect, useState } from 'react';
import { Bell, BellOff, Smartphone } from 'lucide-react';
import {
  deletePushSubscription,
  fetchNotificationPreferences,
  saveNotificationPreferences,
  savePushSubscription,
} from '../lib/supabase';
import {
  getActivePushSubscription,
  getPushSupportInfo,
  getVapidPublicKey,
  serializePushSubscription,
  subscribeBrowserToPush,
  unsubscribeBrowserFromPush,
} from '../utils/pushNotifications';
import { useFeedback } from './feedbackContext';

interface NotificationSettingsSectionProps {
  userId: string;
}

export const NotificationSettingsSection: React.FC<NotificationSettingsSectionProps> = ({
  userId,
}) => {
  const { toast } = useFeedback();
  const [expanded, setExpanded] = useState(false);
  const [isSubscribed, setIsSubscribed] = useState(false);
  const [busy, setBusy] = useState(false);
  const [loading, setLoading] = useState(true);
  const [prefs, setPrefs] = useState({
    paymentsEnabled: true,
    approvalsEnabled: true,
    expensesEnabled: true,
  });

  const support = getPushSupportInfo();
  const hasVapidKey = Boolean(getVapidPublicKey());

  useEffect(() => {
    let cancelled = false;
    async function load() {
      try {
        const [sub, loadedPrefs] = await Promise.all([
          getActivePushSubscription().catch(() => null),
          fetchNotificationPreferences(userId),
        ]);
        if (!cancelled) {
          setIsSubscribed(Boolean(sub));
          setPrefs(loadedPrefs);
        }
      } finally {
        if (!cancelled) setLoading(false);
      }
    }
    void load();
    return () => {
      cancelled = true;
    };
  }, [userId]);

  const handleToggleDevicePush = async () => {
    setBusy(true);
    try {
      if (isSubscribed) {
        const endpoint = await unsubscribeBrowserFromPush();
        if (endpoint) {
          await deletePushSubscription(endpoint);
        }
        setIsSubscribed(false);
        toast.info('Push notifications turned off on this device.');
      } else {
        const sub = await subscribeBrowserToPush();
        const serialized = serializePushSubscription(sub);
        const res = await savePushSubscription(userId, serialized);
        if (!res.success) {
          throw new Error(res.error || 'Could not save push subscription.');
        }
        // Ensure default preferences row exists on first opt-in
        await saveNotificationPreferences(userId, prefs);
        setIsSubscribed(true);
        toast.success('Push notifications enabled on this device!');
      }
    } catch (err: any) {
      toast.error(err.message || 'Could not update notification settings.');
    } finally {
      setBusy(false);
    }
  };

  const handleTogglePref = async (
    key: 'paymentsEnabled' | 'approvalsEnabled' | 'expensesEnabled'
  ) => {
    const next = { ...prefs, [key]: !prefs[key] };
    setPrefs(next);
    const res = await saveNotificationPreferences(userId, next);
    if (!res.success) {
      setPrefs(prefs);
      toast.error(res.error || 'Could not save notification preference.');
    }
  };

  const statusBadge = isSubscribed
    ? { label: 'Active', cls: 'bg-emerald-500/20 text-emerald-300 border-emerald-500/30' }
    : support.permission === 'denied'
    ? { label: 'Blocked', cls: 'bg-rose-500/20 text-rose-300 border-rose-500/30' }
    : { label: 'Off', cls: 'bg-slate-800 text-slate-400 border-white/10' };

  return (
    <div className="pt-3 mt-2 border-t border-white/10 space-y-2.5">
      <button
        type="button"
        onClick={() => setExpanded((prev) => !prev)}
        className="w-full py-2.5 px-3 rounded-xl bg-slate-900 hover:bg-slate-800 border border-white/10 text-xs text-slate-200 font-bold flex items-center justify-between transition-all"
      >
        <span className="flex items-center gap-2">
          {isSubscribed ? (
            <Bell className="w-3.5 h-3.5 text-emerald-400" />
          ) : (
            <BellOff className="w-3.5 h-3.5 text-amber-400" />
          )}
          <span>Push Notifications</span>
        </span>
        <span className={`text-[10px] px-2 py-0.5 rounded-full border font-semibold ${statusBadge.cls}`}>
          {loading ? '...' : statusBadge.label}
        </span>
      </button>

      {expanded && (
        <div className="p-3.5 rounded-2xl bg-slate-900/80 border border-white/10 space-y-3">
          {support.needsIosInstall ? (
            <div className="p-2.5 rounded-xl bg-amber-500/10 border border-amber-500/20 flex items-start gap-2 text-[11px] text-amber-200">
              <Smartphone className="w-3.5 h-3.5 shrink-0 mt-0.5 text-amber-400" />
              <span>
                On iPhone/iPad, tap <strong>Share → Add to Home Screen</strong> and open ChillaraLekka from your home screen (iOS 16.4+) to enable push notifications.
              </span>
            </div>
          ) : !support.supported ? (
            <div className="p-2.5 rounded-xl bg-slate-950 border border-white/10 text-[11px] text-slate-400">
              This browser does not support Web Push notifications. Try Chrome on Android or Safari on an installed iOS Home Screen app.
            </div>
          ) : !hasVapidKey ? (
            <div className="p-2.5 rounded-xl bg-amber-500/10 border border-amber-500/20 text-[11px] text-amber-200">
              Push notifications are not configured on this deployment yet (missing <code>VITE_VAPID_PUBLIC_KEY</code>).
            </div>
          ) : (
            <>
              <button
                type="button"
                disabled={busy || loading || support.permission === 'denied'}
                onClick={handleToggleDevicePush}
                className={`w-full py-2 px-3 rounded-xl text-xs font-bold flex items-center justify-center gap-1.5 transition-all disabled:opacity-50 ${
                  isSubscribed
                    ? 'bg-slate-800 hover:bg-slate-700 text-slate-200 border border-white/10'
                    : 'bg-amber-500 hover:bg-amber-400 text-slate-950 font-black shadow-md shadow-amber-500/20'
                }`}
              >
                {isSubscribed ? <BellOff className="w-3.5 h-3.5" /> : <Bell className="w-3.5 h-3.5" />}
                <span>
                  {busy
                    ? 'Updating...'
                    : isSubscribed
                    ? 'Disable on This Device'
                    : 'Enable Push on This Device'}
                </span>
              </button>

              {support.permission === 'denied' && (
                <p className="text-[10px] text-rose-300 leading-snug">
                  Notifications are blocked by your browser. Open site settings to allow notifications for ChillaraLekka, then reload.
                </p>
              )}
            </>
          )}

          {/* Separate Category Toggles */}
          <div className="pt-2 border-t border-white/5 space-y-2">
            <div className="text-[10px] font-bold uppercase tracking-wider text-slate-500">
              Alert Categories
            </div>

            {(
              [
                {
                  key: 'paymentsEnabled',
                  label: 'Payments & Settlements',
                  desc: 'Marked paid, confirmed & rejected',
                },
                {
                  key: 'approvalsEnabled',
                  label: 'Approvals & Admin',
                  desc: 'Join requests, approved & admin transfer',
                },
                {
                  key: 'expensesEnabled',
                  label: 'New Expenses',
                  desc: 'When you are added to a new bill',
                },
              ] as const
            ).map((item) => {
              const checked = prefs[item.key];
              return (
                <div
                  key={item.key}
                  className="flex items-center justify-between gap-3 py-1"
                >
                  <div className="min-w-0">
                    <div className="text-xs font-semibold text-white">{item.label}</div>
                    <div className="text-[10px] text-slate-400">{item.desc}</div>
                  </div>
                  <button
                    type="button"
                    role="switch"
                    aria-checked={checked}
                    aria-label={item.label}
                    onClick={() => handleTogglePref(item.key)}
                    className={`w-10 h-5 rounded-full transition-colors p-0.5 shrink-0 ${
                      checked ? 'bg-amber-500' : 'bg-slate-700'
                    }`}
                  >
                    <span
                      className={`block w-4 h-4 rounded-full bg-white shadow transition-transform ${
                        checked ? 'translate-x-5' : 'translate-x-0'
                      }`}
                    />
                  </button>
                </div>
              );
            })}
          </div>
        </div>
      )}
    </div>
  );
};
