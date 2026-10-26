import { useState, useEffect } from 'react';
import { useToast } from '../context/ToastContext';
import { api } from '../utils/api';

interface WebhookEvent {
  id: string;
  merchant_id: string;
  event_type: string;
  payload: any;
  delivery_status: string;
  attempts: number;
  last_attempted_at: string | null;
  next_retry_at: string | null;
  created_at: string;
}

export function Webhooks() {
  const [events, setEvents] = useState<WebhookEvent[]>([]);
  const [loading, setLoading] = useState(true);
  const { addToast } = useToast();

  const fetchEvents = async () => {
    try {
      setLoading(true);
      const data = await api.get<any>('/webhooks/events?limit=50');
      setEvents(data.items || data);
    } catch (err: any) {
      console.error(err);
      addToast('Failed to load webhook events', 'error');
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    fetchEvents();
  }, []);

  const handleTestWebhook = async () => {
    try {
      await api.post('/webhooks/test');
      addToast('Test webhook enqueued successfully', 'success');
      setTimeout(fetchEvents, 2000);
    } catch (err: any) {
      addToast(err.message || 'Failed to send test webhook', 'error');
    }
  };

  const handleRetry = async (id: string) => {
    try {
      await api.post(`/webhooks/events/${id}/retry`);
      addToast('Webhook retry scheduled', 'success');
      fetchEvents();
    } catch (err: any) {
      addToast(err.message || 'Failed to retry webhook', 'error');
    }
  };

  return (
    <div className="p-xl bg-background flex-1 flex flex-col">
      <div className="flex justify-between items-center mb-8">
        <div>
          <h1 className="font-headline-lg text-headline-lg text-primary mb-2">Webhook Management</h1>
          <p className="text-body-lg text-on-surface-variant">Monitor real-time webhook deliveries and retry failed events.</p>
        </div>
        <button 
          onClick={handleTestWebhook}
          className="bg-secondary text-on-secondary px-lg py-sm rounded-xl font-label-lg flex items-center gap-xs hover:bg-opacity-90 transition-all"
        >
          <span className="material-symbols-outlined text-[20px]">send</span>
          Send Test Webhook
        </button>
      </div>

      <div className="bg-surface-container-lowest border border-outline-variant rounded-2xl overflow-hidden flex-1 flex flex-col shadow-sm">
        <div className="px-lg py-md border-b border-outline-variant bg-surface-container-low/30">
          <h2 className="font-headline-sm text-primary">Delivery History</h2>
        </div>
        
        <div className="overflow-x-auto flex-1">
          {loading ? (
            <div className="flex items-center justify-center h-48">
              <span className="material-symbols-outlined animate-spin text-secondary text-3xl">refresh</span>
            </div>
          ) : events.length === 0 ? (
            <div className="flex flex-col items-center justify-center h-48 text-on-surface-variant">
              <span className="material-symbols-outlined text-4xl mb-sm opacity-50">inbox</span>
              <p>No webhook events found.</p>
            </div>
          ) : (
            <table className="w-full text-left border-collapse">
              <thead>
                <tr className="bg-surface-container-lowest border-b border-outline-variant">
                  <th className="px-lg py-sm font-label-md text-on-surface-variant w-48">Event ID</th>
                  <th className="px-lg py-sm font-label-md text-on-surface-variant">Type</th>
                  <th className="px-lg py-sm font-label-md text-on-surface-variant w-32">Status</th>
                  <th className="px-lg py-sm font-label-md text-on-surface-variant text-center w-24">Attempts</th>
                  <th className="px-lg py-sm font-label-md text-on-surface-variant w-48">Date</th>
                  <th className="px-lg py-sm font-label-md text-on-surface-variant text-right w-32">Action</th>
                </tr>
              </thead>
              <tbody>
                {events.map((event) => (
                  <tr key={event.id} className="border-b border-outline-variant hover:bg-surface-container-low/50 transition-colors">
                    <td className="px-lg py-md font-code-sm text-secondary truncate max-w-[12rem]">{event.id}</td>
                    <td className="px-lg py-md">
                      <span className="font-label-md bg-surface-variant px-sm py-xs rounded-lg text-primary">{event.event_type}</span>
                    </td>
                    <td className="px-lg py-md">
                      {event.delivery_status === 'DELIVERED' && <span className="text-success font-label-md flex items-center gap-xs"><span className="material-symbols-outlined text-[16px]">check_circle</span> Delivered</span>}
                      {event.delivery_status === 'PENDING' && <span className="text-tertiary font-label-md flex items-center gap-xs"><span className="material-symbols-outlined text-[16px]">schedule</span> Pending</span>}
                      {event.delivery_status === 'FAILED' && <span className="text-error font-label-md flex items-center gap-xs"><span className="material-symbols-outlined text-[16px]">error</span> Failed</span>}
                    </td>
                    <td className="px-lg py-md text-center font-body-sm">{event.attempts}</td>
                    <td className="px-lg py-md text-on-surface-variant font-body-sm">{new Date(event.created_at).toLocaleString()}</td>
                    <td className="px-lg py-md text-right">
                      {event.delivery_status === 'FAILED' && (
                        <button 
                          onClick={() => handleRetry(event.id)}
                          className="text-error hover:bg-error-container hover:text-on-error-container px-sm py-xs rounded-lg font-label-md transition-colors inline-flex items-center gap-xs"
                        >
                          <span className="material-symbols-outlined text-[16px]">replay</span>
                          Retry
                        </button>
                      )}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          )}
        </div>
      </div>
    </div>
  );
}
