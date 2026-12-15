import { useRef, useState } from 'react';
import {
  Alert, BoundedList, Button, Dialog, FilterBar, Input, ItemRow, PageHeader, PageShell, SectionPanel,
  Stack, StatusBanner, defineChronaPage, useConfirmation, useLocale, useModuleHost, useModuleMutation, useModuleQuery, useUnsavedChanges,
} from '@chrona/web-ui';
import type { RecordItem } from './checklist';
import { ChecklistWorkspace } from './Workspace';

export default defineChronaPage(function ChecklistPage() {
  const host = useModuleHost();
  return host.id === 'sidebar' ? <Summary /> : <Checklist workspace={host.props.layout === 'workspace'} />;
});

function Summary() {
  const zh = useLocale() === 'zh-CN';
  const list = useModuleQuery<{ items: RecordItem[] }>('list');
  return <SectionPanel title={zh ? '待办清单' : 'Checklist'} count={list.data?.items.length}
    action={<Button size="xs" disabled={list.isFetching} onClick={() => void list.refetch()}>{zh ? '刷新' : 'Refresh'}</Button>}>
    {list.isPending && <StatusBanner title={zh ? '正在加载事项…' : 'Loading items…'} />}
    {list.isError && <Alert>{zh ? '无法读取事项。' : 'Could not load items.'}</Alert>}
    {list.data && <BoundedList items={list.data.items} getKey={item => item.id}
      emptyTitle={zh ? '暂无事项' : 'No items yet'} renderItem={item => <ItemRow title={item.title} />} />}
  </SectionPanel>;
}

function Checklist({ workspace }: { workspace: boolean }) {
  const zh = useLocale() === 'zh-CN';
  const t = (cn: string, en: string) => zh ? cn : en;
  const [search, setSearch] = useState('');
  const [creating, setCreating] = useState(false);
  const [title, setTitle] = useState('');
  const addId = useRef<string | undefined>(undefined);
  const [editing, setEditing] = useState<{ record: RecordItem; draft: string }>();
  const list = useModuleQuery<{ items: RecordItem[] }>('list');
  const reload = async () => { await list.refetch(); };
  const add = useModuleMutation('add', { onSuccess: async () => { addId.current = undefined; setTitle(''); setCreating(false); await reload(); } });
  const rename = useModuleMutation('rename', { onSuccess: async () => { setEditing(undefined); await reload(); } });
  const remove = useModuleMutation('remove', { onSuccess: reload });
  const confirm = useConfirmation();
  const pending = add.isPending || rename.isPending || remove.isPending;
  const createDirty = creating && Boolean(title.trim());
  const editDirty = editing !== undefined && editing.draft !== editing.record.title;
  useUnsavedChanges(createDirty || editDirty || pending);

  async function closeCreate() {
    if (pending) return;
    if (createDirty && !await confirm({ title: t('放弃未保存的修改？', 'Discard unsaved changes?'), action: t('放弃修改', 'Discard changes'), danger: true })) return;
    setCreating(false);
    setTitle('');
    add.reset();
  }

  async function closeEdit() {
    if (pending) return;
    if (editDirty && !await confirm({ title: t('放弃未保存的修改？', 'Discard unsaved changes?'), action: t('放弃修改', 'Discard changes'), danger: true })) return;
    setEditing(undefined);
    rename.reset();
  }

  async function deleteItem(record: RecordItem) {
    if (!await confirm({ title: t('删除事项？', 'Delete item?'), message: record.title, action: t('删除', 'Delete'), danger: true })) return;
    remove.mutate({ id: record.id });
  }

  const allItems = list.data?.items ?? [];
  const term = search.trim().toLocaleLowerCase();
  const filtered = allItems.filter(item => item.title.toLocaleLowerCase().includes(term));

  const addButton = <Button size="sm" variant="primary" disabled={pending} onClick={() => setCreating(true)}>{t('添加事项', 'Add item')}</Button>;
  const filters = <FilterBar
    searchValue={search}
    onSearchChange={setSearch}
    searchPlaceholder={t('搜索事项…', 'Search items…')}
    onReset={term ? () => setSearch('') : undefined}
    meta={list.data ? t(`共 ${filtered.length} / ${allItems.length} 项`, `${filtered.length} of ${allItems.length}`) : undefined}
  />;
  const row = (record: RecordItem) => <ItemRow
    title={record.title}
    primaryAction={<Button size="xs" variant="outline" disabled={pending} aria-label={t(`编辑「${record.title}」`, `Edit “${record.title}”`)}
      onClick={() => setEditing({ record, draft: record.title })}>{t('编辑', 'Edit')}</Button>}
    menuLabel={t(`更多操作：${record.title}`, `More actions for ${record.title}`)}
    menuItems={[
      { label: t('删除', 'Delete'), danger: true, disabled: pending, onClick: () => void deleteItem(record) },
    ]}
  />;
  const status = <>
    {remove.isError && <Alert>{t('无法确认是否已删除，请刷新列表核对。', 'Could not confirm the deletion. Refresh the list to check.')}</Alert>}
    {list.isError && <Alert>{t('无法读取事项。', 'Could not load items.')} <Button size="xs" onClick={() => void list.refetch()}>{t('重试', 'Retry')}</Button></Alert>}
    {list.isPending && <StatusBanner title={t('正在加载事项…', 'Loading items…')} />}
    {list.data && !filtered.length && <StatusBanner title={term ? t('没有匹配的事项。', 'No matching items.') : t('暂无事项。可使用「添加事项」新建。', 'No items yet. Use Add item to create one.')} />}
  </>;

  return <>
    {workspace ? <ChecklistWorkspace items={filtered} filters={filters} add={addButton} status={status} row={row} /> :
      <PageShell width="standard">
        <PageHeader level={1} title={t('待办清单', 'Checklist')} actions={addButton} filters={filters} />
        {status}
        {filtered.length > 0 && <SectionPanel title={t('事项列表', 'Items')} count={filtered.length} flush>
          <ul className="ui-item-list">{filtered.map(record => <li key={record.id}>{row(record)}</li>)}</ul>
        </SectionPanel>}
      </PageShell>}

    <Dialog open={creating} title={t('添加事项', 'Add item')} closeLabel={t('关闭', 'Close')} onClose={() => void closeCreate()}>
      <form className="ui-stack" onSubmit={event => {
        event.preventDefault();
        if (title.trim() && !pending) {
          addId.current ??= crypto.randomUUID();
          add.mutate({ id: addId.current, title: title.trim() });
        }
      }}>
        <Input label={t('事项标题', 'Item title')} value={title} maxLength={160} required disabled={pending} onChange={event => {
          addId.current = undefined;
          add.reset();
          setTitle(event.target.value);
        }} />
        {add.isError && <Alert>{t('无法确认是否已添加。标题已保留，请刷新列表核对。', 'Could not confirm the addition. Your title is still here. Refresh the list to check.')}</Alert>}
        <Stack row className="ui-dialog-actions">
          <Button type="button" variant="outline" disabled={pending} onClick={() => void closeCreate()}>{t('取消', 'Cancel')}</Button>
          <Button variant="primary" type="submit" disabled={!title.trim() || pending} loading={add.isPending}>{t('添加事项', 'Add item')}</Button>
        </Stack>
      </form>
    </Dialog>

    <Dialog open={Boolean(editing)} title={t('编辑事项', 'Edit item')} closeLabel={t('关闭', 'Close')} onClose={() => void closeEdit()}>
      {editing && <form className="ui-stack" onSubmit={event => {
        event.preventDefault();
        if (editDirty && editing.draft.trim() && !pending) rename.mutate({ id: editing.record.id, title: editing.draft.trim() });
      }}>
        <Input label={t('事项标题', 'Item title')} value={editing.draft} maxLength={160} required disabled={pending}
          onChange={event => setEditing({ ...editing, draft: event.target.value })} />
        {rename.isError && <Alert>{t('无法保存，修改已保留。', 'Could not save. Your edits are still here.')}</Alert>}
        <Stack row className="ui-dialog-actions">
          <Button type="button" variant="outline" disabled={pending} onClick={() => void closeEdit()}>{t('取消', 'Cancel')}</Button>
          <Button variant="primary" type="submit" disabled={!editing.draft.trim() || !editDirty || pending} loading={rename.isPending}>{t('保存更改', 'Save changes')}</Button>
        </Stack>
      </form>}
    </Dialog>
  </>;
}
