import { useWorkspace } from '../../context/WorkspaceContext';
import type { NotificationItem } from '../../types';

export const useOpenNotification = () => {
  const { markNotificationRead, setActiveTab } = useWorkspace();
  return (notification: NotificationItem) => {
    markNotificationRead(notification.id);
    if (notification.linkPath) {
      window.history.pushState({}, '', notification.linkPath);
      window.dispatchEvent(new PopStateEvent('popstate'));
      return;
    }
    setActiveTab(notification.linkTab);
  };
};
