import { useEffect } from 'react';
import { registerSW } from 'virtual:pwa-register';
import { logError } from '../../utils/logError';

// تسجيل التطبيق (PWA) مع تحديث تلقائي:
// عند رفع نسخة جديدة تُفعَّل تلقائياً عند أول فتح للصفحة، دون أي نافذة سؤال.
export const PWAUpdater = () => {
  useEffect(() => {
    registerSW({
      immediate: true,
      onRegisterError: logError('PWAUpdater.register'),
    });
  }, []);

  return null;
};
