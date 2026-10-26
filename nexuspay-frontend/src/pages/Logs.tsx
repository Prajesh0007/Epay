import { useState, useEffect } from 'react';
import { clsx } from 'clsx';
import { twMerge } from 'tailwind-merge';
import { useToast } from '../context/ToastContext';
import { api } from '../utils/api';

function cn(...inputs: (string | undefined | null | false)[]) {
  return twMerge(clsx(inputs));
}

export function Logs() {
  const { addToast } = useToast();
  const [filter, setFilter] = useState('All');
  const [logs, setLogs] = useState<any[]>([]);
  const [selectedLog, setSelectedLog] = useState<any>(null);
  const [isDetailsOpen, setIsDetailsOpen] = useState(false);

  useEffect(() => {
    const fetchLogs = async () => {
      try {
        const data = await api.get<any[]>('/logs');
        setLogs(data);
      } catch (err: any) {
        addToast(err.message || 'Failed to fetch logs', 'error');
      }
    };
    fetchLogs();
  }, [addToast]);

  const filteredLogs = logs.filter(log => {
    if (filter === 'All') return true;
    if (filter === 'Errors') return log.status >= 400;
    return true;
  });

  return (
    <div className="flex-1 p-margin-mobile md:p-margin-desktop w-full flex flex-col h-full overflow-hidden">
      <div className="flex flex-col md:flex-row md:items-end justify-between gap-md mb-lg">
        <div>
          <h1 className="font-headline-lg-mobile md:font-headline-lg text-headline-lg-mobile md:text-headline-lg text-primary mb-xs">API Logs</h1>
          <p className="font-body-md text-body-md text-on-surface-variant max-w-2xl">Monitor your integration's API requests and responses in real-time.</p>
        </div>
      </div>

      <div className="bg-surface-container-lowest rounded-t border border-b-0 border-outline-variant p-md flex flex-col md:flex-row gap-md items-center justify-between">
        <div className="flex flex-wrap gap-sm w-full md:w-auto">
          <div className="inline-flex rounded border border-outline-variant bg-surface overflow-hidden">
            {['All', 'Errors'].map(status => (
              <button 
                key={status}
                onClick={() => setFilter(status)}
                className={cn(
                  "px-md py-xs font-label-md text-label-md transition-colors border-r border-outline-variant flex items-center gap-xs",
                  filter === status ? "bg-secondary-container text-on-secondary-container" : "text-on-surface-variant hover:bg-surface-variant"
                )}
              >
                {status}
              </button>
            ))}
          </div>
        </div>
        <button onClick={() => addToast('Log streaming connected', 'success')} className="flex items-center gap-xs px-sm py-xs border border-outline-variant rounded bg-surface hover:bg-surface-variant transition-colors font-label-md text-label-md text-secondary">
          <span className="flex h-2 w-2 relative">
            <span className="animate-ping absolute inline-flex h-full w-full rounded-full bg-secondary opacity-75"></span>
            <span className="relative inline-flex rounded-full h-2 w-2 bg-secondary"></span>
          </span>
          Streaming Live
        </button>
      </div>

      <div className="bg-surface-container-lowest border border-outline-variant rounded-b overflow-hidden shadow-sm flex-1 flex flex-col min-h-0">
        <div className="overflow-x-auto overflow-y-auto flex-1 custom-scrollbar">
          <table className="w-full text-left border-collapse">
            <thead className="bg-surface-container-low border-b border-outline-variant sticky top-0 z-10">
              <tr>
                <th className="py-sm px-md font-label-md text-label-md text-outline uppercase tracking-wider whitespace-nowrap">Status</th>
                <th className="py-sm px-md font-label-md text-label-md text-outline uppercase tracking-wider whitespace-nowrap">Method</th>
                <th className="py-sm px-md font-label-md text-label-md text-outline uppercase tracking-wider whitespace-nowrap">Path</th>
                <th className="py-sm px-md font-label-md text-label-md text-outline uppercase tracking-wider whitespace-nowrap">Time</th>
                <th className="py-sm px-md font-label-md text-label-md text-outline uppercase tracking-wider whitespace-nowrap text-right">Action</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-outline-variant bg-surface-container-lowest font-code-sm text-code-sm">
              {filteredLogs.map(log => (
                <tr key={log.id} className="transition-colors cursor-pointer hover:bg-surface-variant/30 group">
                  <td className="py-sm px-md">
                    <span className={cn(
                      "px-2 py-0.5 rounded font-bold",
                      log.status >= 200 && log.status < 300 ? "text-[#137333] bg-[#e6f4ea]" : "text-on-error-container bg-error-container"
                    )}>
                      {log.status}
                    </span>
                  </td>
                  <td className="py-sm px-md text-secondary font-bold">{log.method}</td>
                  <td className="py-sm px-md text-primary">{log.path}</td>
                  <td className="py-sm px-md text-on-surface-variant">{new Date(log.created_at).toLocaleTimeString()} <span className="text-outline">({log.duration_ms}ms)</span></td>
                  <td className="py-sm px-md text-right">
                    <button onClick={() => { setSelectedLog(log); setIsDetailsOpen(true); }} className="font-label-md text-label-md text-on-surface-variant hover:text-primary transition-colors opacity-0 group-hover:opacity-100">View Payload</button>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </div>

      {/* View Log Details Modal */}
      {isDetailsOpen && selectedLog && (
        <div className="fixed inset-0 bg-on-background/40 backdrop-blur-sm z-[100] flex items-center justify-center p-md text-left">
          <div className="bg-surface-container-lowest border border-outline-variant rounded-xl shadow-lg w-full max-w-lg overflow-hidden flex flex-col max-h-[90vh]">
            <div className="px-lg py-md border-b border-outline-variant flex justify-between items-center bg-surface-container-low">
              <h2 className="font-headline-md text-headline-md text-primary">API Log Details</h2>
              <button 
                onClick={() => { setIsDetailsOpen(false); setSelectedLog(null); }} 
                className="text-on-surface-variant hover:text-primary transition-colors cursor-pointer flex items-center justify-center"
              >
                <span className="material-symbols-outlined">close</span>
              </button>
            </div>

            <div className="flex-1 overflow-y-auto p-lg space-y-md custom-scrollbar">
              <div className="grid grid-cols-2 gap-sm">
                <div>
                  <span className="block font-label-md text-[10px] text-outline uppercase tracking-wider">Log ID</span>
                  <span className="font-code-sm text-code-sm text-secondary font-medium select-all">{selectedLog.id}</span>
                </div>
                <div>
                  <span className="block font-label-md text-[10px] text-outline uppercase tracking-wider">IP Address</span>
                  <span className="font-code-sm text-code-sm text-on-surface-variant">{selectedLog.ip_address || 'N/A'}</span>
                </div>
              </div>

              <div className="grid grid-cols-2 gap-sm border-t border-outline-variant pt-sm">
                <div>
                  <span className="block font-label-md text-[10px] text-outline uppercase tracking-wider">Endpoint</span>
                  <span className="font-body-sm text-body-sm text-primary font-bold">
                    <span className="text-secondary mr-xs">{selectedLog.method}</span> {selectedLog.path}
                  </span>
                </div>
                <div>
                  <span className="block font-label-md text-[10px] text-outline uppercase tracking-wider">Response Code</span>
                  <span className={cn(
                    "inline-flex items-center px-2 py-0.5 rounded font-bold text-xs mt-xs",
                    selectedLog.status >= 200 && selectedLog.status < 300 ? "text-[#137333] bg-[#e6f4ea]" : "text-on-error-container bg-error-container"
                  )}>
                    {selectedLog.status}
                  </span>
                </div>
              </div>

              <div className="grid grid-cols-2 gap-sm border-t border-outline-variant pt-sm">
                <div>
                  <span className="block font-label-md text-[10px] text-outline uppercase tracking-wider">Latency</span>
                  <span className="font-body-sm text-body-sm text-primary">{selectedLog.duration_ms} ms</span>
                </div>
                <div>
                  <span className="block font-label-md text-[10px] text-outline uppercase tracking-wider">Timestamp</span>
                  <span className="font-body-sm text-body-sm text-on-surface-variant">{new Date(selectedLog.created_at).toLocaleString()}</span>
                </div>
              </div>

              <div className="border-t border-outline-variant pt-sm">
                <span className="block font-label-md text-[10px] text-outline uppercase tracking-wider mb-xs">Log Payload (JSON)</span>
                <pre className="bg-surface-container-low p-sm rounded border border-outline-variant text-[11px] overflow-x-auto font-code-sm text-on-surface-variant max-h-40 scrollbar-thin">
                  {JSON.stringify(selectedLog, null, 2)}
                </pre>
              </div>

              <div className="border-t border-outline-variant pt-md flex justify-end">
                <button
                  type="button"
                  onClick={() => { setIsDetailsOpen(false); setSelectedLog(null); }}
                  className="px-md py-sm bg-primary text-on-primary rounded font-label-md text-label-md hover:bg-primary-container transition-colors"
                >
                  Close
                </button>
              </div>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
