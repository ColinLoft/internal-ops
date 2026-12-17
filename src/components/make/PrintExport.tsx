import { useState } from 'react';

export function PrintExport({ title, headings, rows }: { title: string; headings: string[]; rows: string[][] }) {
  const [message,setMessage] = useState('');
  function print() {
    setMessage('');
    const frame = document.createElement('iframe');
    frame.title = 'Printable export';
    frame.style.cssText = 'position:fixed;width:0;height:0;border:0';
    document.body.append(frame);
    try {
      const doc = frame.contentDocument;
      const view = frame.contentWindow;
      if (!doc || !view) throw new Error('The printable export is unavailable in this browser.');
      doc.title = title;
      const style = doc.createElement('style');
      style.textContent = '@page{margin:14mm}body{font:11pt system-ui,sans-serif;color:#111;background:white}h1{font-size:20pt}table{width:100%;border-collapse:collapse;overflow-wrap:anywhere}thead{display:table-header-group}tr{break-inside:avoid}th,td{text-align:left;padding:6px;border-bottom:1px solid #bbb}';
      doc.head.append(style);
      const heading = doc.createElement('h1');
      heading.textContent = title;
      const table = doc.createElement('table');
      for (const label of headings) {
        const cell = doc.createElement('th');
        cell.scope = 'col'; cell.textContent = label;
        const head = table.tHead ?? table.createTHead();
        (head.rows[0] ?? head.insertRow()).append(cell);
      }
      const body = table.createTBody();
      for (const row of rows) {
        const line = body.insertRow();
        for (const value of row) line.insertCell().textContent = value || '—';
      }
      doc.body.append(heading,table);
      view.addEventListener('afterprint',() => frame.remove(),{ once:true });
      view.print();
    } catch (failure) {
      frame.remove();
      setMessage(failure instanceof Error ? failure.message : 'The printable export could not be opened.');
    }
  }
  return <><button type="button" onClick={print}>Print / save PDF</button>{message && <small role="alert">{message}</small>}</>;
}
