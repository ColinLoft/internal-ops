import React, { useEffect, useRef } from 'react';
import { ArrowRight, Bell, X } from 'lucide-react';
import { useWorkspace } from '../../context/WorkspaceContext';
import type { NotificationItem } from '../../types';
import { notificationFeed } from './notificationFeed';
import { notificationIcon } from './NotificationsPage';
import { useOpenNotification } from './useOpenNotification';
import './notificationCenter.css';

const typeLabels: Record<NotificationItem['type'], string> = {
  announcement: 'Announcement',
  calendar: 'Calendar',
  call: 'Call',
  mention: 'Mention',
  message: 'Message',
  organization: 'Organization',
  system: 'System',
  task: 'Task',
};

const actionLabels: Partial<Record<NotificationItem['type'], string>> = {
  message: 'Reply',
  mention: 'Reply',
  calendar: 'View event',
  task: 'Open task',
};

export const NotificationCenter: React.FC<{ onClose: () => void }> = ({ onClose }) => {
  const { notifications, unreadNotificationCount, markAllNotificationsRead, markNotificationRead } = useWorkspace();
  const openNotification = useOpenNotification();
  const groups = notificationFeed(notifications);
  const closeRef = useRef<HTMLButtonElement>(null);

  useEffect(() => { closeRef.current?.focus(); }, []);

  return (
    <div role="dialog" aria-label="Notifications" className="notification-popover">
      <header className="notification-popover-header">
        <div>
          <h2>Notifications</h2>
          <p aria-live="polite">{unreadNotificationCount ? `${unreadNotificationCount} unread` : 'No unread notifications'}</p>
        </div>
        <button type="button" className="notification-popover-mark" disabled={!unreadNotificationCount} onClick={markAllNotificationsRead}>
          Mark all as read
        </button>
        <button ref={closeRef} type="button" className="notification-popover-close" onClick={onClose} aria-label="Close notifications">
          <X size={18} aria-hidden="true" />
        </button>
      </header>

      <div className="notification-popover-feed">
        {groups.length ? groups.map(({ label, entries }) => (
          <section key={label}>
            <h3>{label}</h3>
            <ul>
              {entries.map(({ item, date, timestamp, fullTimestamp }) => {
                const Icon = notificationIcon(item.type);
                const action = actionLabels[item.type];
                const open = () => { openNotification(item); onClose(); };
                return (
                  <li key={item.id} className="notification-popover-item" data-unread={!item.isRead}>
                    <button type="button" className="notification-popover-row" onClick={open}>
                      <Icon className="notification-popover-type" size={18} aria-hidden="true" />
                      <span className="notification-popover-copy">
                        <span className="notification-popover-title">{item.title}</span>
                        {item.description && <span className="notification-popover-description">{item.description}</span>}
                        <span className="notification-popover-meta">
                          {!item.isRead && <span className="sr-only">Unread. </span>}
                          {typeLabels[item.type]}
                          {timestamp && <>
                            <span aria-hidden="true">{' · '}</span>
                            {date ? <time dateTime={date.toISOString()} title={fullTimestamp}>{timestamp}</time> : timestamp}
                          </>}
                        </span>
                      </span>
                      {!item.isRead && <span className="notification-popover-dot" aria-hidden="true" />}
                    </button>
                    {(action || !item.isRead) && (
                      <div className="notification-popover-actions">
                        {action && <button type="button" onClick={open}>{action}</button>}
                        {!item.isRead && <button type="button" onClick={() => markNotificationRead(item.id)}>Mark as read</button>}
                      </div>
                    )}
                  </li>
                );
              })}
            </ul>
          </section>
        )) : (
          <div className="notification-popover-empty">
            <Bell size={22} aria-hidden="true" />
            <p>You’re all caught up</p>
            <span>New alerts and updates will show up here.</span>
          </div>
        )}
      </div>

      <footer>
        <a href="/notifications" onClick={(event) => {
          if (event.metaKey || event.ctrlKey || event.shiftKey || event.altKey) return;
          event.preventDefault();
          window.history.pushState({}, '', '/notifications');
          window.dispatchEvent(new PopStateEvent('popstate'));
          onClose();
        }}>
          View all notifications <ArrowRight size={16} aria-hidden="true" />
        </a>
      </footer>
    </div>
  );
};
