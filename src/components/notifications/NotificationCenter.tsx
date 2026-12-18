import React, { useEffect, useId, useRef, useState } from 'react';
import { AtSign, Bell, Building2, Calendar, Check, Clock, Info, ListChecks, Megaphone, MessageSquare, Phone, X } from 'lucide-react';
import { useWorkspace } from '../../context/WorkspaceContext';
import type { NotificationItem } from '../../types';
import { isOverdueFollowUp, notificationCategory, notificationFeed } from './notificationFeed';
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

const typeIcons: Record<NotificationItem['type'], typeof Bell> = {
  announcement: Megaphone,
  calendar: Calendar,
  call: Phone,
  mention: AtSign,
  message: MessageSquare,
  organization: Building2,
  system: Info,
  task: ListChecks,
};

const tabs = [
  { id: 'all', label: 'All' },
  { id: 'messages', label: 'Messages' },
  { id: 'system', label: 'System' },
] as const;
type Tab = typeof tabs[number]['id'];

export const NotificationCenter: React.FC<{ onClose: () => void }> = ({ onClose }) => {
  const { notifications, markAllNotificationsRead, markNotificationRead } = useWorkspace();
  const openNotification = useOpenNotification();
  const [tab, setTab] = useState<Tab>('all');
  const id = useId();
  const dialogRef = useRef<HTMLDivElement>(null);
  const feedRef = useRef<HTMLDivElement>(null);
  const unread = { all: 0, messages: 0, system: 0 };
  for (const item of notifications) {
    if (item.isRead) continue;
    unread.all += 1;
    unread[notificationCategory(item)] += 1;
  }
  const groups = notificationFeed(tab === 'all' ? notifications : notifications.filter((item) => notificationCategory(item) === tab));

  useEffect(() => { dialogRef.current?.focus(); }, []);

  const selectTab = (next: Tab) => {
    setTab(next);
    if (feedRef.current) feedRef.current.scrollTop = 0;
  };
  const onTabKey = (event: React.KeyboardEvent<HTMLDivElement>) => {
    const index = tabs.findIndex(({ id }) => id === tab);
    const next = event.key === 'Home' ? tabs[0]
      : event.key === 'End' ? tabs[tabs.length - 1]
      : event.key === 'ArrowRight' ? tabs[(index + 1) % tabs.length]
      : event.key === 'ArrowLeft' ? tabs[(index + tabs.length - 1) % tabs.length]
      : null;
    if (!next) return;
    event.preventDefault();
    selectTab(next.id);
    document.getElementById(`${id}-${next.id}`)?.focus();
  };

  return (
    <div ref={dialogRef} role="dialog" aria-labelledby={`${id}-title`} tabIndex={-1} className="notification-popover flown-popover-surface">
      <header className="notification-popover-header">
        <h2 id={`${id}-title`}>Notifications{unread.all > 0 && <span className="notification-popover-badge">{unread.all > 99 ? '99+' : unread.all}<span className="sr-only"> unread</span></span>}</h2>
        <button type="button" className="notification-popover-mark" disabled={!unread.all} onClick={() => {
          dialogRef.current?.focus();
          markAllNotificationsRead();
        }}>
          Mark all as read
        </button>
        <button type="button" className="notification-popover-close" onClick={onClose} aria-label="Close notifications">
          <X size={16} aria-hidden="true" />
        </button>
      </header>

      <div className="notification-popover-tabs" role="tablist" aria-label="Notification categories" onKeyDown={onTabKey}>
        {tabs.map(({ id: category, label }) => (
          <button
            key={category}
            id={`${id}-${category}`}
            type="button"
            role="tab"
            aria-selected={tab === category}
            aria-controls={`${id}-feed`}
            tabIndex={tab === category ? 0 : -1}
            onClick={() => selectTab(category)}
          >
            {label}
            {unread[category] > 0 && <span className="notification-popover-count">{unread[category]}<span className="sr-only"> unread</span></span>}
          </button>
        ))}
      </div>

      <div ref={feedRef} id={`${id}-feed`} className="notification-popover-feed" role="tabpanel" aria-labelledby={`${id}-${tab}`} tabIndex={0}>
        {groups.length ? groups.map(({ label, entries }) => (
          <div key={label ?? 'older'}>
            {label && <h3>{label}</h3>}
            <ul>
              {entries.map(({ item, date, timestamp, fullTimestamp }) => {
                const overdue = isOverdueFollowUp(item);
                const Icon = overdue ? Clock : typeIcons[item.type];
                return (
                  <li key={item.id} className="notification-popover-item" data-unread={!item.isRead}>
                    <button type="button" className="notification-popover-row" onClick={() => {
                      openNotification(item);
                      onClose();
                    }}>
                      <span className="notification-popover-type" aria-hidden="true" data-overdue={overdue || undefined}>
                        <Icon size={18} />
                        {!item.isRead && <span className="notification-popover-dot" />}
                      </span>
                      <span className="notification-popover-copy">
                        <span className="notification-popover-title">{item.title}</span>
                        {item.description && <span className="notification-popover-description">{item.description}</span>}
                        <span className="notification-popover-meta">
                          {!item.isRead && <span className="sr-only">Unread. </span>}
                          <span data-overdue={overdue || undefined}>{overdue ? 'Overdue' : typeLabels[item.type]}</span>
                          {timestamp && <span aria-hidden="true">·</span>}
                          {timestamp && (date
                            ? <time className="notification-popover-time" dateTime={date.toISOString()} title={fullTimestamp}>{timestamp}</time>
                            : <span className="notification-popover-time">{timestamp}</span>)}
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
          </div>
        )) : (
          <div className="notification-popover-empty">
            <span className="notification-popover-empty-icon"><Bell size={20} aria-hidden="true" /></span>
            <p>{tab === 'messages' ? 'No message notifications' : tab === 'system' ? 'No system notifications' : 'You’re all caught up'}</p>
            <span>{tab === 'all' ? 'New activity will show up here.' : 'Nothing in this category right now.'}</span>
          </div>
        )}
      </div>

    </div>
  );
};
