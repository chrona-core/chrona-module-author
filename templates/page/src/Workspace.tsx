import { useEffect, useRef, useState, type ReactNode } from 'react';
import {
  ActionOption, Button, ScrollArea, SectionPanel, SplitWorkspace, Stack,
  WorkspaceHeader, useLocale, useModuleHost,
} from '@chrona/web-ui';
import type { RecordItem } from './checklist';

export function ChecklistWorkspace({ items, filters, add, status, row }: {
  items: RecordItem[]; filters: ReactNode; add: ReactNode; status: ReactNode;
  row: (record: RecordItem) => ReactNode;
}) {
  const zh = useLocale() === 'zh-CN';
  const { renderSidebar } = useModuleHost();
  const [selected, select] = useState<string>();
  const [mobileList, showList] = useState(true);
  const [mobile, setMobile] = useState(() => matchMedia('(max-width: 767px)').matches);
  useEffect(() => {
    const media = matchMedia('(max-width: 767px)');
    const update = () => setMobile(media.matches);
    media.addEventListener('change', update);
    return () => media.removeEventListener('change', update);
  }, []);
  const [open, setOpen] = useState(false);
  const [drawer, setDrawer] = useState(true);
  const trigger = useRef<HTMLButtonElement>(null);
  const root = useRef<HTMLDivElement>(null);
  const current = items.find(item => item.id === selected) ?? items[0];
  const available = Boolean(renderSidebar);
  useEffect(() => {
    if (!available) { setOpen(false); return; }
    const observer = new ResizeObserver(([entry]) => setDrawer(entry.contentRect.width < 1024));
    observer.observe(root.current!);
    return () => observer.disconnect();
  }, [available]);
  const close = () => { setOpen(false); trigger.current?.focus(); };
  const list = zh ? '事项列表' : 'Items';
  const detail = zh ? '事项详情' : 'Item details';
  return <div ref={root} style={{ display: 'flex', height: '100%', minHeight: 0 }}>
    <div style={{ flex: 1, minWidth: 0 }}>
      <SplitWorkspace title={zh ? '待办清单' : 'Checklist'} sidebarLabel={list} mainLabel={detail}
        mobileSidebarOpen={mobileList} onMobileSidebarOpenChange={showList}
        sidebar={<>{filters}<ScrollArea label={list}><Stack>
          {mobile && add}
          {mobile && status}
          {items.map(item => <ActionOption key={item.id} compact label={item.title} selected={item.id === current?.id}
            onClick={() => { select(item.id); showList(false); }} />)}
        </Stack></ScrollArea></>}>
        <WorkspaceHeader title={detail}>
          <Stack row>{renderSidebar && <Button ref={trigger} size="sm" variant="outline" aria-expanded={open}
            onKeyDown={event => { if (open && event.key === 'Escape') close(); }}
            onClick={() => setOpen(!open)}>{zh ? '扩展' : 'Extensions'}</Button>}{add}</Stack>
        </WorkspaceHeader>
        <ScrollArea label={detail}>
          {status}
          {current && <SectionPanel title={zh ? '当前事项' : 'Selected item'} flush>{row(current)}</SectionPanel>}
        </ScrollArea>
      </SplitWorkspace>
    </div>
    {open && renderSidebar && (drawer ? renderSidebar({ drawer, onClose: close }) :
      <div style={{ display: 'flex', paddingBlockStart: 48 }}>{renderSidebar({ onClose: close })}</div>)}
  </div>;
}
