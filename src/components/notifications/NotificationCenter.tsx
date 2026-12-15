import React, { useEffect, useRef } from 'react';
import { ArrowRight, Bell, Check, X } from 'lucide-react';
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

export const NotificationCenter: React.FC<{ onClose: () => void }> = ({ onClose }) => {
  const { notifications, unreadNotificationCount, markAllNotificationsRead, markNotificationRead } = useWorkspace();
  const openNotification = useOpenNotification();
  const groups = notificationFeed(notifications);
  const dialogRef = useRef<HTMLDivElement>(null);

  useEffect(() => { dialogRef.current?.focus(); }, []);

  return (
    <div ref={dialogRef} role="dialog" aria-label="Notifications" tabIndex={-1} className="notification-popover">
      <header className="notification-popover-header">
        <div>
          <h2>Notifications</h2>
          <p aria-live="polite">{unreadNotificationCount ? `${unreadNotificationCount} unread` : 'All read'}</p>
        </div>
        <button type="button" className="notification-popover-mark" disabled={!unreadNotificationCount} onClick={() => {
          dialogRef.current?.focus();
          markAllNotificationsRead();
        }}>
          Mark all as read
        </button>
        <button type="button" className="notification-popover-close" onClick={onClose} aria-label="Close notifications">
          <X size={16} aria-hidden="true" />
        </button>
      </header>

      <div className="notification-popover-feed">
        {groups.length ? groups.map(({ label, entries }) => (
          <section key={label}>
            <h3>{label}</h3>
            <ul>
              {entries.map(({ item, date, timestamp, fullTimestamp }) => {
                const Icon = notificationIcon(item.type);
                return (
                  <li key={item.id} className="notification-popover-item" data-unread={!item.isRead}>
                    <button type="button" className="notification-popover-row" onClick={() => {
                      openNotification(item);
                      onClose();
                    }}>
                      <span className="notification-popover-type" aria-hidden="true">
                        <Icon size={16} />
                        {!item.isRead && <span className="notification-popover-dot" />}
                      </span>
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
                    </button>
                    {!item.isRead && (
                      <button
                        type="button"
                        className="notification-popover-read"
                        aria-label={`Mark as read: ${item.title}`}
                        title="Mark as read"
                        onClick={(event) => {
                          const row = event.currentTarget.previousElementSibling;
                          if (row instanceof HTMLButtonElement) row.focus();
                          markNotificationRead(item.id);
                        }}
                      >
                        <Check size={16} aria-hidden="true" />
                      </button>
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
