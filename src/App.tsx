import { useEffect, useMemo, useRef, useState } from 'react';
import type { ReactNode, FormEvent, CSSProperties } from 'react';
import { ArrowUpRight, ArrowLeft, CalendarDays, Check, CheckCheck, ChevronDown, ChevronLeft, ChevronRight, CircleHelp, Copy, Download, ExternalLink, FolderOpen, Link2, ListFilter, LoaderCircle, MapPin, Monitor, Palette as PaletteIcon, Pencil, Plus, RefreshCw, Search, Settings2, ShieldCheck, SlidersHorizontal, Sparkles, Trash2, X, ZoomIn, AlertTriangle, MoreHorizontal } from 'lucide-react';
import type { CalendarEvent, EventEdit, Palette, Project, Source } from './types';
import { PALETTES } from './types';
import { addDays, dateKey, daysFor, dayLabel, eventOnDay, eventTiming, formatTime, monday, rangeLabel, readableDay, timingToIso, TIMEZONE } from './dates';
import type { EventTiming } from './dates';
import { cleanText, fetchEvents, safeUrl, simplifyText } from './api';
import { loadProject, parseProject, STORAGE_KEY } from './storage';
import { canShareImages, caption, dimensions, download, exportDailySlide, exportPackage, exportPages, photoFiles, renderDailyProject, renderProject, selectedEvents, shareImages, slideFile, svgUrl } from './render';
import type { ExportType, RenderResult } from './render';
import { DAILY_SIZE } from './daily-layout';
import type { DailyDay } from './daily-layout';
import { localDateFont, importDateFont, clearDateFont } from './date-font';
import { WorkspaceTabs, useCompactScreen } from './WorkspaceTabs';
import type { WorkspaceTab } from './WorkspaceTabs';
import { ExportOptions } from './ExportOptions';
import { PaperSheetSwitch, PreviewPalette } from './PreviewPalette';
import { APP_BUILD, useUpdateCheck } from './update';
import { isTeamsEvent, projectEvents } from './event-filters';

const formatName = (format: Project['format']) => ({ portrait: 'Post 4:5', story: 'Story 9:16', original: 'Original' })[format];
const categoryLabel = (event: CalendarEvent) => event.manual ? 'YOUR EVENT' : event.category.toUpperCase();

function Button({ children, onClick, className = '', disabled = false, title, type = 'button' }: { children: ReactNode; onClick?: () => void; className?: string; disabled?: boolean; title?: string; type?: 'button' | 'submit' }) {
  return <button type={type} onClick={onClick} className={`button ${className}`} disabled={disabled} title={title}>{children}</button>;
}
function Modal({ title, subtitle, children, onClose, wide = false }: { title: string; subtitle?: string; children: ReactNode; onClose: () => void; wide?: boolean }) {
  const ref = useRef<HTMLDivElement>(null);
  const closeRef = useRef(onClose);
  useEffect(() => { closeRef.current = onClose; }, [onClose]);
  useEffect(() => {
    const before = document.activeElement as HTMLElement;
    const container = ref.current!;
    const getFocusable = () => Array.from(container.querySelectorAll<HTMLElement>('button,input,select,textarea,a[href]')).filter(e => !e.hasAttribute('disabled') && e.offsetParent !== null);
    getFocusable()[0]?.focus();
    const handle = (e: KeyboardEvent) => {
      if (e.key === 'Escape') closeRef.current();
      if (e.key === 'Tab') {
        const items = getFocusable(), first = items[0], last = items.at(-1);
        if (e.shiftKey && document.activeElement === first) { e.preventDefault(); last?.focus(); }
        else if (!e.shiftKey && document.activeElement === last) { e.preventDefault(); first?.focus(); }
      }
    };
    document.addEventListener('keydown',handle); const overflow = document.body.style.overflow; document.body.style.overflow = 'hidden';
    return () => { document.removeEventListener('keydown',handle); document.body.style.overflow = overflow; before?.focus(); };
  }, []);
  return <div className="modal-backdrop" onMouseDown={e => { if (e.target === e.currentTarget) onClose(); }}><div ref={ref} className={`modal ${wide ? 'wide' : ''}`} role="dialog" aria-modal="true" aria-label={title}><div className="modal-header"><div><h2>{title}</h2>{subtitle && <p>{subtitle}</p>}</div><button className="icon-button" aria-label="Close dialog" onClick={onClose}><X size={20}/></button></div>{children}</div></div>;
}
const cancelled = (e: CalendarEvent) => /cancelled|canceled|postponed/i.test(e.status);
const sourceRange = (p: Project) => `${p.source.id}:${p.source.url}:${p.source.provider}:${p.week}`;

export default function App() {
  const [project, setProject] = useState<Project>(loadProject);
  const [query, setQuery] = useState('');
  const [category, setCategory] = useState('All');
  const [originFilter,setOriginFilter] = useState('All');
  const [dayFocus,setDayFocus] = useState('all');
  const [selectedOnly, setSelectedOnly] = useState(false);
  const [syncing, setSyncing] = useState(false);
  const [syncError, setSyncError] = useState('');
  const [refresh, setRefresh] = useState(0);
  const [syncNote, setSyncNote] = useState('');
  const [result, setResult] = useState<RenderResult | null>(null);
  const [daily, setDaily] = useState<DailyDay[]>([]);
  const [renderError, setRenderError] = useState('');
  const [dailyError, setDailyError] = useState('');
  const [rendering, setRendering] = useState(true);
  const [page, setPage] = useState(0);
  const [previewKind, setPreviewKind] = useState<'weekly' | 'daily'>('weekly');
  const [dailyDate, setDailyDate] = useState('');
  const [dailyPage, setDailyPage] = useState(0);
  const [previewUrl, setPreviewUrl] = useState('');
  const [modal, setModal] = useState<'source'|'manual'|'export'|'help'|'preview'|'project'|'week'|null>(null);
  const [editing, setEditing] = useState<CalendarEvent | null>(null);
  const [toast, setToastState] = useState<{ text: string; action?: { label: string; run: () => void } } | null>(null);
  const setToast = (text: string, action?: { label: string; run: () => void }) => setToastState(text ? { text, action } : null);
  const [saveError, setSaveError] = useState('');
  const [exporting, setExporting] = useState(false);
  const [canShare] = useState(canShareImages);
  const appUpdate = useUpdateCheck();
  // Images rendered for the share sheet, kept when iOS needs a second tap to open it.
  const [prepared, setPrepared] = useState<{ key: string; files: File[] } | null>(null);
  const [exportType, setExportType] = useState<ExportType>('png');
  const [mobileTab, setMobileTab] = useState<WorkspaceTab>('events');
  const compact = useCompactScreen();
  const [filtersOpen, setFiltersOpen] = useState(false);
  const [dateFontName,setDateFontName] = useState(()=>localDateFont()?.name || '');
  const [fontRevision,setFontRevision] = useState(0);
  const importRef = useRef<HTMLInputElement>(null);
  const fontRef = useRef<HTMLInputElement>(null);
  const update = (patch: Partial<Project>) => setProject(p => ({ ...p, ...patch }));
  const days = daysFor(project.week, project.layout);
  const activeEvents = useMemo(() => projectEvents(project).filter(e => days.some(day => eventOnDay(e,day,project.timezone))), [project.events,project.manualEvents,project.edits,project.week,project.layout,project.timezone]);
  const selected = useMemo(() => selectedEvents(project), [project]);
  const categories = ['All', ...new Set(activeEvents.flatMap(e => e.labels?.length ? e.labels : [e.category]))].sort((a,b) => a === 'All' ? -1 : b === 'All' ? 1 : a.localeCompare(b));
  const origins = [...new Set(activeEvents.map(e => e.manual ? 'Your events' : e.origin || project.source.name))].sort();
  const teamsEvents = activeEvents.filter(event => isTeamsEvent(event, project.edits[event.id]));
  const selectedTeams = teamsEvents.filter(event => project.selected.includes(event.id)).length;
  const visible = activeEvents.filter(e => (!project.hideTeams || !isTeamsEvent(e,project.edits[e.id])) && (originFilter === 'All' || (e.manual ? 'Your events' : e.origin || project.source.name) === originFilter) && (category === 'All' || e.category === category || e.labels?.includes(category)) && (!selectedOnly || project.selected.includes(e.id)) && `${e.title} ${e.location} ${e.description}`.toLowerCase().includes(query.toLowerCase()));
  const canSuggest = visible.some(e=>!project.selected.includes(e.id)&&!cancelled(e)&&days.some(day=>(dayFocus==='all'||dayFocus===day)&&!project.skippedDays.includes(day)&&eventOnDay(e,day,project.timezone)));
  const isDaily = previewKind === 'daily';
  const dailyDay = daily.find(item => item.day === dailyDate) ?? daily[0];
  const currentPage = isDaily ? Math.min(dailyDay?.day === dailyDate ? dailyPage : 0, Math.max(0, (dailyDay?.pages.length ?? 1) - 1)) : page;
  const previewPages = isDaily ? dailyDay?.pages : result?.pages;
  const previewPage = previewPages?.[currentPage];
  const previewWarnings = isDaily ? dailyDay?.warnings : result?.warnings;
  const previewError = isDaily ? dailyError : renderError;
  const previewTitle = isDaily ? `Daily Stories for ${dailyDay?.day || 'your selected dates'}` : `${project.layout === 'weekend' ? 'Weekend' : project.layout === 'full-week' ? 'Full week' : 'Weekday'} schedule`;
  const dims = isDaily ? DAILY_SIZE : dimensions(project);
  const liveRange = project.fetchedRange === sourceRange(project);
  const weeklyDisabled = !selected.length || rendering || !result?.count || !!renderError || !!result.warnings.length;
  const dailyDisabled = !selected.length || rendering || !dailyDay || !!dailyError || !!dailyDay.warnings.length;
  const slideDisabled = isDaily ? dailyDisabled : weeklyDisabled;
  const dailyIssue = daily.find(item => item.warnings.length);
  const packageIssue = rendering ? 'Updating your package…'
    : weeklyDisabled ? renderError || result?.warnings[0] || 'Select events for the weekly schedule.'
    : dailyError || (dailyIssue ? `${readableDay(dailyIssue.day)}: ${dailyIssue.warnings[0]}` : !daily.length ? 'Select events to create Daily Stories.' : '');
  const filterCount = Number(category !== 'All') + Number(originFilter !== 'All') + Number(project.hideTeams);
  const panelProps = (id: WorkspaceTab, label: string) => compact
    ? { id:`panel-${id}`, role:'tabpanel', 'aria-labelledby':`tab-${id}`, tabIndex:0 }
    : { id:`panel-${id}`, 'aria-label':label };

  useEffect(() => {
    const timer = setTimeout(() => { try { localStorage.setItem(STORAGE_KEY,JSON.stringify(project)); setSaveError(''); } catch { setSaveError('Browser storage is full or unavailable. Download your project to keep your work.'); } }, 300);
    return () => clearTimeout(timer);
  }, [project]);
  // Toasts with an action, such as Undo, stay longer so there is time to reach them.
  useEffect(() => { if (toast) { const timer = setTimeout(() => setToastState(null), toast.action ? 8000 : 4000); return () => clearTimeout(timer); } }, [toast]);
  useEffect(() => {
    const controller = new AbortController(); let active = true, timedOut = false;
    const timeout = setTimeout(() => { timedOut = true; controller.abort(); },45000);
    setSyncing(true); setSyncError(''); setSyncNote('');
    fetchEvents(project.source,project.week,controller.signal).then(data => {
      if (!active) return;
      setProject(p => ({ ...p, events: data.events, fetchedAt: new Date().toISOString(), fetchedRange: sourceRange(p) }));
      setSyncNote(`${data.events.length} events · ${data.pages} API page${data.pages === 1 ? '' : 's'}${data.skipped ? ` · ${data.skipped} invalid entries skipped` : ''}`);
    }).catch(error => {
      if (!active || error.name === 'AbortError' && !timedOut) return;
      setSyncError(timedOut ? 'The calendar took too long to respond. Your saved work is still here; try refreshing.' : `${error.message || 'Could not connect.'} Your saved work is still available. If this is another website, its API must allow browser requests (CORS).`);
    }).finally(() => { clearTimeout(timeout); if (active) setSyncing(false); });
    return () => { active = false; clearTimeout(timeout); controller.abort(); };
  }, [project.week,project.source.id,project.source.url,project.source.provider,refresh]);
  useEffect(() => {
    let active = true; setRendering(true);
    const timer = setTimeout(async () => {
      const [weeklyResult, dailyResult] = await Promise.allSettled([renderProject(project), renderDailyProject(project)]);
      if (!active) return;
      if (weeklyResult.status === 'fulfilled') {
        setResult(weeklyResult.value); setRenderError(''); setPage(p => Math.min(p, weeklyResult.value.pages.length - 1));
      } else {
        setResult(null); setRenderError(weeklyResult.reason instanceof Error ? weeklyResult.reason.message : 'Could not render the weekly schedule.');
      }
      if (dailyResult.status === 'fulfilled') {
        setDaily(dailyResult.value); setDailyError('');
      } else {
        setDaily([]); setDailyError(dailyResult.reason instanceof Error ? dailyResult.reason.message : 'Could not render Daily Stories.');
      }
      setRendering(false);
    }, 80);
    return () => { active = false; clearTimeout(timer); };
  }, [project,fontRevision]);
  useEffect(() => {
    const url = previewPage ? svgUrl(previewPage.svg) : '';
    setPreviewUrl(url);
    return () => { if (url) URL.revokeObjectURL(url); };
  }, [previewPage]);
  function toggleEvent(id: string) {
    setProject(p => {
      const removing = p.selected.includes(id);
      const event = projectEvents(p).find(e=>e.id===id);
      return {...p,selected:removing?p.selected.filter(x=>x!==id):[...p.selected,id],skippedDays:removing||!event?p.skippedDays:p.skippedDays.filter(day=>!days.includes(day)||!eventOnDay(event,day,p.timezone))};
    });
  }
  async function chooseDateFont(file?: File) {
    if (!file) return;
    try { setDateFontName(await importDateFont(file)); setFontRevision(n=>n+1); setToast('Display font saved in this browser.'); }
    catch(error) { setToast(error instanceof Error ? error.message : 'Could not load the font.'); }
    if (fontRef.current) fontRef.current.value = '';
  }
  function autoPick() {
    const chosen = new Set(project.selected);
    const picks = days.filter(day=>(dayFocus==='all'||dayFocus===day)&&!project.skippedDays.includes(day)).flatMap(day => {
      const items = visible.filter(e => !chosen.has(e.id) && !cancelled(e) && eventOnDay(e,day,project.timezone));
      const event = [...items].sort((a,b) => Number(!/UNBC|Clubs/i.test(a.category))-Number(!/UNBC|Clubs/i.test(b.category)) || a.title.length-b.title.length || a.start.localeCompare(b.start))[0];
      if(event)chosen.add(event.id);
      return event ? [event.id] : [];
    });
    update({ selected: [...chosen] }); setToast(picks.length?`Added ${picks.length} suggestions. Your other selections are kept.`:'No new suggestions. Show all events or adjust the filters to add more.');
  }
  function saveProject() { download(new Blob([JSON.stringify(project,null,2)], { type: 'application/json' }), `ote-project-${project.week}.json`); setToast('Project downloaded. Import it anytime to keep editing.'); }
  async function importProject(file?: File) {
    if (!file) return;
    try { if (file.size > 15*1024*1024) throw new Error('Project file must be smaller than 15 MB.'); const imported = parseProject(JSON.parse(await file.text())); setProject(imported); setPage(0); setCategory('All'); setDayFocus('all'); setOriginFilter('All'); setSelectedOnly(false); setToast('Project restored. Reconnecting to its calendar.'); }
    catch (error) { setToast(error instanceof Error ? error.message : 'Could not import the project.'); }
    if (importRef.current) importRef.current.value = '';
  }
  async function copyCaption(day?: DailyDay) {
    const text = caption(project, day);
    try { await navigator.clipboard.writeText(text); setToast('Caption copied, with dates, event details, and source links.'); }
    catch { download(new Blob([text],{type:'text/plain'}),`ote-caption-${day?.day ?? project.week}.txt`); setToast('Caption downloaded as a text file.'); }
  }
  async function saveToPhotos(scope: 'photos' | 'photo-slide') {
    const key = `${scope}|${exportType}|${previewUrl}|${isDaily ? dailyDay?.day : ''}|${currentPage}|${daily.length}|${result?.pages.length}`;
    let files = prepared?.key === key ? prepared.files : null;
    if (!files) {
      files = scope === 'photos' ? await photoFiles(project, result, daily, exportType)
        : previewPage ? await slideFile(previewPage, exportType, isDaily && dailyDay ? `ote-daily-${dailyDay.day}-${currentPage + 1}` : `ote-${project.week}-${currentPage + 1}`) : [];
      if (!files.length) return;
      setPrepared({ key, files });
    }
    try {
      if (await shareImages(files)) { setPrepared(null); setToast(`Shared ${files.length} image${files.length === 1 ? '' : 's'}. Choose “Save Images” to add them to Photos.`); }
    } catch (error) {
      // Safari only opens the share sheet straight from a tap; rendering can outlast that window.
      if (error instanceof DOMException && error.name === 'NotAllowedError') setToast(`${files.length} image${files.length === 1 ? ' is' : 's are'} ready. Tap “Open share sheet” to save to Photos.`);
      else throw error;
    }
  }
  async function performExport(output: 'package' | 'weekly' | 'slide' | 'photos' | 'photo-slide') {
    if (exporting || rendering) return;
    if (output === 'photos' || output === 'photo-slide') {
      // Skip the busy state when images are prepared so the share call stays inside the tap.
      if (!prepared) setExporting(true);
      try { await saveToPhotos(output); }
      catch (error) { setToast(error instanceof Error ? error.message : 'Sharing failed.'); }
      finally { setExporting(false); }
      return;
    }
    setExporting(true);
    try {
      if (output === 'package' && result && !packageIssue) {
        await exportPackage(project, result, daily, exportType);
        setToast('Your weekly schedule and Daily Stories are ready in a ZIP.');
      } else if (output === 'weekly' && result && !weeklyDisabled) {
        await exportPages(project, result, exportType, true, page);
        setToast('Your weekly slides and caption are ready in a ZIP.');
      } else if (output === 'slide' && !slideDisabled && previewPage) {
        if (isDaily && dailyDay) await exportDailySlide(dailyDay, previewPage, exportType);
        else if (result) await exportPages(project, result, exportType, false, page);
        setToast('Your image is ready.');
      }
    }
    catch(error) { setToast(error instanceof Error ? error.message : 'Export failed.'); }
    finally { setExporting(false); }
  }
  function clearSelection() {
    const previous = project.selected, count = selected.length;
    update({ selected: previous.filter(id => !selected.some(e => e.id === id)) });
    setToast(`Cleared ${count} selected event${count === 1 ? '' : 's'}.`, { label: 'Undo', run: () => setProject(p => ({ ...p, selected: [...new Set([...p.selected, ...previous])] })) });
  }
  function fillDay(day:string) {
    const picks = visible.filter(e=>!project.selected.includes(e.id)&&eventOnDay(e,day,project.timezone)&&!cancelled(e)).sort((a,b)=>a.title.length-b.title.length).slice(0,1);
    update({selected:[...new Set([...project.selected,...picks.map(e=>e.id)])],skippedDays:project.skippedDays.filter(d=>d!==day)});
    setToast(picks.length ? `Added another event for ${dayLabel(day)}. You can select more.` : 'No new events match these filters on this date.');
  }
  function selectDay(day:string,items:CalendarEvent[],all:boolean) {
    const ids=new Set(items.filter(e=>!cancelled(e)||project.selected.includes(e.id)).map(e=>e.id));
    update({selected:all?project.selected.filter(id=>!ids.has(id)):[...new Set([...project.selected,...items.filter(e=>!cancelled(e)).map(e=>e.id)])],skippedDays:all?project.skippedDays:project.skippedDays.filter(d=>d!==day)});
  }
  function switchTemplate(template:Project['template']) {
    if(template===project.template)return;
    update(template==='list'?{template,layout:'full-week',format:'story',showTime:false}:{template,layout:project.layout==='full-week'?'weekly':project.layout,showTime:true});
    setDayFocus('all');setPage(0);
  }
  function setWeek(value: string) { if (!value) return; update({ week: monday(value) }); setPage(0); setCategory('All'); setDayFocus('all'); }
  function goToPreviewPage(index: number) {
    if (isDaily && dailyDay) { setDailyDate(dailyDay.day); setDailyPage(index); }
    else setPage(index);
  }

  // Prepared share images go stale as soon as the design or format changes.
  useEffect(() => { setPrepared(null); }, [project, exportType]);

  const exportOptions = <ExportOptions project={project} days={days} daily={daily} previewDay={isDaily ? dailyDay : undefined}
    weeklySvg={result?.pages[0]?.svg} weeklySlides={result?.pages.length || 0} dailySvg={(daily[0]?.pages[1] ?? daily[0]?.pages[0])?.svg}
    page={currentPage}
    type={exportType} onType={setExportType} exporting={exporting} weeklyDisabled={weeklyDisabled} slideDisabled={slideDisabled} packageIssue={packageIssue}
    canShare={canShare} sharePrepared={prepared?.key.split('|')[0] as 'photos' | 'photo-slide' | undefined}
    onDownload={output => void performExport(output)} onCaption={() => void copyCaption(isDaily ? dailyDay : undefined)}/>;

  return <div className="app-shell">
    {(appUpdate.status === 'available' || appUpdate.status === 'updating') && <div className="update-banner" role="status"><RefreshCw size={15}/><span>A new version of Media Studio is ready.</span><button onClick={() => void appUpdate.update()} disabled={appUpdate.status === 'updating'}>{appUpdate.status === 'updating' ? 'Updating…' : 'Update'}</button></div>}
    <header className="app-header compact-header">
      <div className="studio-brand"><span className="studio-monogram">m<span>✳</span></span><h1>Media Studio</h1></div>
      <button className="mobile-project-button icon-button" aria-label="Project menu" onClick={() => setModal('project')}><MoreHorizontal size={23}/></button>
      <div className="project-actions"><span className={`saved-status ${saveError ? 'warning' : ''}`}><ShieldCheck size={14}/>{saveError ? 'Save unavailable' : 'Saved on this device'}</span><Button className="secondary compact" onClick={() => importRef.current?.click()}><FolderOpen size={15}/>Open project</Button><Button className="secondary compact" onClick={saveProject}><Download size={15}/>Save project</Button><button className="icon-button" aria-label="How Media Studio works" onClick={() => setModal('help')}><CircleHelp size={18}/></button><input ref={importRef} type="file" accept=".json,application/json" className="sr-only" aria-label="Import project file" onChange={e => void importProject(e.target.files?.[0])}/></div>
    </header>
    <main>
      <section className="workspace-toolbar" aria-label="Schedule controls"><div className="date-controls"><button className="mobile-week-picker" aria-label="Choose week" title={rangeLabel(days)} onClick={() => setModal('week')}><span>{rangeLabel(days)}</span><ChevronDown size={15}/></button><span className="toolbar-label"><CalendarDays size={16}/>Your week</span><button className="icon-button" aria-label="Previous week" onClick={() => setWeek(addDays(project.week,-7))}><ChevronLeft size={17}/></button><label className="date-picker"><span>{rangeLabel(days)}</span><ChevronDown size={14}/><input type="date" value={project.week} aria-label="Week starting" onChange={e => setWeek(e.target.value)}/></label><button className="icon-button" aria-label="Next week" onClick={() => setWeek(addDays(project.week,7))}><ChevronRight size={17}/></button><button className="text-button today-button" onClick={() => setWeek(dateKey(new Date(),project.timezone))}>This week</button></div><div className="toolbar-right"><label className="mobile-range-select"><select aria-label="Schedule range" value={project.layout} onChange={e => { update({layout:e.target.value as Project['layout']}); setPage(0); setDayFocus('all'); }}><option value="weekly">Weekdays</option><option value="weekend">Weekend</option>{project.template==='list' && <option value="full-week">Full week</option>}</select><ChevronDown size={14}/></label><span className="timezone">Pacific time</span><div className="segmented layout-switch"><button aria-pressed={project.layout === 'weekly'} className={project.layout === 'weekly' ? 'active' : ''} onClick={() => { update({ layout:'weekly' }); setPage(0); setDayFocus('all'); }}>Weekdays</button><button aria-pressed={project.layout === 'weekend'} className={project.layout === 'weekend' ? 'active' : ''} onClick={() => { update({ layout:'weekend' }); setPage(0); setDayFocus('all'); }}>Weekend</button>{project.template==='list' && <button aria-pressed={project.layout==='full-week'} className={project.layout==='full-week'?'active':''} onClick={()=>{update({layout:'full-week'});setPage(0);setDayFocus('all');}}>Full week</button>}</div></div></section>
      {saveError && <div className="global-alert"><AlertTriangle size={16}/>{saveError}<button onClick={saveProject}>Save project</button></div>}
      <div className={`studio-grid mobile-${mobileTab}`}>
        <section className="panel events-panel" {...panelProps('events','Choose events')}><div className="events-intro"><div className="panel-heading"><div><span className="step">01</span><h2>Events</h2></div><button className="icon-button" aria-label="Add a custom event" title="Add your own event" onClick={() => setModal('manual')}><Plus size={19}/></button></div>
          <div className="source-card"><span className="source-icon"><Link2 size={17}/></span><div><strong>{project.source.name}</strong><span className={syncError ? 'source-offline' : ''}><span className={`status-dot ${syncError ? 'offline' : ''}`}/>{syncing ? 'Syncing your calendar…' : syncError ? 'Saved calendar · offline' : liveRange ? 'Connected to live calendar' : 'Waiting for calendar'}</span></div><button className="icon-button" aria-label="Refresh calendar" title={syncNote || 'Refresh calendar'} disabled={syncing} onClick={() => setRefresh(n => n+1)}><RefreshCw className={syncing ? 'spinning' : ''} size={16}/></button><button className="icon-button" aria-label="Change calendar source" title="Calendar connection" onClick={() => setModal('source')}><Settings2 size={16}/></button></div></div>
          {syncError && <div className="sync-error" role="alert"><AlertTriangle size={15}/><div>{syncError}<button className="text-button" onClick={() => setRefresh(n => n+1)}>Try again</button></div></div>}
          <div className={`event-filters ${filtersOpen ? 'filters-expanded' : ''}`}><div className="search-controls"><label className="search-field"><Search size={16}/><input type="search" value={query} onChange={e => setQuery(e.target.value)} placeholder="Search events" aria-label="Search events"/></label><button className={`mobile-filter-button ${filterCount ? 'active' : ''}`} aria-expanded={filtersOpen} aria-controls="event-filter-options teams-filter-options" onClick={() => setFiltersOpen(value => !value)}><ListFilter size={17}/>Filters{filterCount > 0 && <span>{filterCount}</span>}</button></div><div className="filter-row" id="event-filter-options"><label className="category-select"><ListFilter size={14}/><select value={category} aria-label="Event category" onChange={e => setCategory(e.target.value)}>{categories.map(c => <option key={c} value={c}>{c==='All'?'All labels':c}</option>)}</select><ChevronDown size={12}/></label><label className="category-select source-filter"><Link2 size={12}/><select aria-label="Event source" value={originFilter} onChange={e=>setOriginFilter(e.target.value)}><option value="All">All sources</option>{origins.map(origin=><option key={origin}>{origin}</option>)}</select><ChevronDown size={12}/></label></div><label className="teams-filter" id="teams-filter-options"><input type="checkbox" aria-label="Hide Microsoft Teams events" checked={project.hideTeams} onChange={e => update({hideTeams:e.target.checked})}/><span>Hide Microsoft Teams events</span>{teamsEvents.length > 0 && <small>{teamsEvents.length} {project.hideTeams ? 'hidden' : 'found'}</small>}</label>{project.hideTeams && selectedTeams > 0 && <div className="teams-filter-status" id="teams-filter-status"><span>{selectedTeams} selected Teams event{selectedTeams===1?' stays':'s stay'} in your design</span></div>}<div className="date-browse-controls"><div className="date-selection-heading"><span>Browse dates</span><button className={`selected-filter ${selectedOnly ? 'active' : ''}`} aria-pressed={selectedOnly} aria-label={`Selected only ${selected.length}`} title="Filter the event list to your selections" onClick={() => setSelectedOnly(v => !v)}>{compact ? 'Selected' : 'Selected only'} <span>{selected.length}</span></button></div><div className="date-chips" role="group" aria-label="Browse events by date"><button className={dayFocus==='all'?'active':''} aria-label="Show all dates" aria-pressed={dayFocus==='all'} onClick={()=>setDayFocus('all')}>All</button>{days.map(day=><button className={`date-chip ${dayFocus===day?'active':''}`} key={day} aria-label={`Show ${day}`} aria-pressed={dayFocus===day} onClick={()=>setDayFocus(day)}><span>{dayLabel(day)}</span><strong>{Number(day.slice(8))}</strong></button>)}</div></div>{selectedOnly && <div className="selection-filter-note">Showing selected events only.<button onClick={()=>setSelectedOnly(false)}>Show all events</button></div>}{!selected.length && <p className="selection-hint">Select several events per date. Use the pencil to edit.</p>}</div>
          <div className="events-scroll">
            {syncing && !activeEvents.length ? <div className="empty-state"><LoaderCircle size={25} className="spinning"/><h3>Finding your week</h3><p>Loading every page of the calendar.</p></div> : visible.length === 0 ? <div className="empty-state"><CalendarDays size={28}/><h3>{query || selectedOnly || activeEvents.length > 0 ? 'No matching events' : 'A little room in your week'}</h3><p>{query || activeEvents.length > 0 ? 'Adjust your search or filters to see more events.' : selectedOnly ? 'Select events from the calendar to see them here.' : 'No events for these dates. Try another week or add one of your own.'}</p>{activeEvents.length > 0 && <Button className="secondary" onClick={() => { setQuery('');setCategory('All');setOriginFilter('All');setSelectedOnly(false);update({hideTeams:false}); }}>Reset filters</Button>}{!query && !selectedOnly && <Button className="secondary" onClick={() => setModal('manual')}><Plus size={15}/>Add an event</Button>}</div> : days.filter(day=>dayFocus==='all'||dayFocus===day).map(day => {
              const items = visible.filter(e => eventOnDay(e,day,project.timezone)).sort((a,b) => a.start.localeCompare(b.start));
              const available=items.filter(e=>!cancelled(e));
              const allSelected=items.some(e=>project.selected.includes(e.id))&&available.every(e=>project.selected.includes(e.id));
              const daySelected=activeEvents.filter(e=>project.selected.includes(e.id)&&eventOnDay(e,day,project.timezone)).length;
              return <div className={`day-group ${project.skippedDays.includes(day)?'day-skipped':''}`} key={day}><div className="day-group-controls"><div className="day-group-heading"><span>{dayLabel(day,compact ? 'short' : 'long')} <span>{readableDay(day)}</span></span><label className="day-include"><input type="checkbox" aria-label={`Include ${day}`} checked={!project.skippedDays.includes(day)} onChange={e=>update({skippedDays:e.target.checked?project.skippedDays.filter(d=>d!==day):[...project.skippedDays,day]})}/>In design</label></div><div className="day-selection-tools"><span>{daySelected} selected · {items.length} available</span><button aria-label={`${allSelected?'Clear shown':'Select all'} ${day}`} disabled={!items.length} onClick={()=>selectDay(day,items,allSelected)}>{allSelected?'Clear shown':'Select all'}</button><button aria-label={`Add suggestion ${day}`} title="Add the next unselected suggestion for this date" disabled={!available.some(e=>!project.selected.includes(e.id))} onClick={()=>fillDay(day)}><Sparkles size={10}/><span>Suggest</span></button></div></div>{project.skippedDays.includes(day)&&<p className="date-skipped-note">Hidden from your design. Turn on “In design” to include this date.</p>}{items.length === 0 ? <p className="no-events">Nothing on the calendar.</p> : items.map(event => {
                const isSelected = project.selected.includes(event.id), edit = project.edits[event.id];
                return (<div className={`event-card ${isSelected ? 'is-selected' : ''} ${cancelled(event) ? 'is-cancelled' : ''}`} key={event.id}><label className="event-select"><input type="checkbox" checked={isSelected} disabled={cancelled(event) && !isSelected} onChange={() => toggleEvent(event.id)} aria-label={`Select ${event.title}`}/><span className="checkbox-ui">{isSelected && <Check size={12} strokeWidth={3}/>}</span><div className="event-info"><span className={`event-category category-${event.category.toLowerCase()}`}>{categoryLabel(event)}{edit && ' · EDITED'}</span><h3>{edit?.title ?? event.title}</h3><p>{edit?.timeLabel ?? formatTime(event,day,project.timezone)}</p>{(edit?.location ?? event.location) && <span className="event-location" title={edit?.location ?? event.location}><MapPin size={11}/>{edit?.location ?? event.location}</span>}{cancelled(event) && <span className="cancelled-label">{event.status}</span>}</div></label><button className="edit-event" aria-label={`Edit ${event.title}`} title="Edit for this post" onClick={() => setEditing(event)}><Pencil size={13}/></button></div>);
              })}</div>;
            })}
          </div>
          <div className="events-footer"><Button className="auto-button" disabled={syncing || !canSuggest} onClick={autoPick}><Sparkles size={15}/>Add suggestions</Button><button className="text-button" disabled={!selected.length} onClick={clearSelection}>Clear</button></div>
        </section>
        <section className="preview-panel" {...panelProps('preview','Live design preview')}><div className="preview-heading"><div><span className="step">{compact ? '03' : '02'}</span><span>Live preview</span><span className="preview-live-dot"/></div></div>
          <div className="preview-output-controls">
            <div className="preview-output-switch" role="group" aria-label="Preview output">
              <button type="button" aria-pressed={!isDaily} aria-label="Weekly schedule" onClick={() => setPreviewKind('weekly')}>{compact ? 'Weekly' : 'Weekly schedule'}</button>
              <button type="button" aria-pressed={isDaily} aria-label="Daily Stories" onClick={() => setPreviewKind('daily')}>{compact ? 'Daily' : 'Daily Stories'}</button>
            </div>
            {isDaily && dailyDay && <select className="daily-date-select" aria-label="Daily Story date" value={dailyDay.day} onChange={event => { setDailyDate(event.target.value); setDailyPage(0); }}>
              {days.map(day => { const ready = daily.some(item => item.day === day); const label = readableDay(day, { weekday:'short' });
                return <option key={day} value={day} disabled={!ready}>{ready ? label : `${label} · ${project.skippedDays.includes(day) ? 'hidden from design' : 'no events selected'}`}</option>; })}
            </select>}
          </div>
          <div className="canvas-workspace"><button className="preview-zoom" aria-label="Enlarge preview" title="Enlarge preview" onClick={() => setModal('preview')} disabled={!previewUrl}><ZoomIn size={17}/></button><div className={`artboard ${rendering ? 'is-rendering' : ''}`} style={{ '--artboard-ratio': dims.width/dims.height } as CSSProperties}>{previewUrl && previewPage ? <img src={previewUrl} alt={`${previewTitle} preview, slide ${currentPage+1} of ${previewPages?.length || 1}`} className="schedule-image"/> : <div className="preview-loading">{rendering && <LoaderCircle size={26} className="spinning"/>}<span>{rendering ? 'Preparing your design' : isDaily && !previewError ? 'Select events to create Daily Stories' : 'Preview unavailable'}</span></div>}</div>{previewError && <div className="preview-error" role="alert">{previewError}</div>}
            {!selected.length && !rendering && <div className="preview-hint"><span><ArrowLeft size={14}/></span>{compact ? <button onClick={() => setMobileTab('events')}>Choose events for your design</button> : 'Select a few events to bring this to life'}</div>}
          </div>
          {compact && <PreviewPalette project={project} update={update} daily={isDaily}/>}
          {previewPages && previewPages.length > 1 && <div className="preview-pagination" aria-label="Preview slides"><button className="icon-button" aria-label="Previous slide" disabled={currentPage===0} onClick={() => goToPreviewPage(currentPage-1)}><ChevronLeft size={17}/></button><span className="slide-position">{isDaily ? (currentPage === 0 ? 'Cover' : 'Event') + ' · ' : ''}Slide {currentPage+1} / {previewPages.length}</span>{previewPages.length <= 10 && <div className="slide-dots">{previewPages.map((p,i) => <button key={i} className={currentPage===i ? 'active' : ''} aria-current={currentPage===i ? 'true' : undefined} aria-label={`Show slide ${i+1}`} onClick={() => goToPreviewPage(i)}><span>{p.number}</span></button>)}</div>}<button className="icon-button" aria-label="Next slide" disabled={currentPage===previewPages.length-1} onClick={() => goToPreviewPage(currentPage+1)}><ChevronRight size={17}/></button></div>}
          <div className="preview-meta"><span><Monitor size={13}/>{dims.width} × {dims.height} px</span><span>{isDaily ? `${dailyDay?.events.length ?? 0} event(s) on this date` : `${previewPages?.length || 1} slide${previewPages?.length===1?'':'s'} · ${selected.length} event${selected.length===1?'':'s'}`}</span></div>
          {!!previewWarnings?.length && <div className="layout-warnings" role="alert"><AlertTriangle size={16}/><div><strong>A quick layout check</strong>{previewWarnings.map(w => <p key={w}>{w}</p>)}</div></div>}
          {!isDaily && result && result.pages.length > 1 && !result.warnings.length && <div className="pagination-note"><CheckCheck size={15}/><div><strong>{selected.length} events selected · {result.pages.length} slides</strong><p>This slide shows {result.pages[page]?.eventCount || 0} events. Use the arrows to see the rest. Extra slides keep the text readable.</p>{project.template==='cards' && <button className="text-button" onClick={()=>switchTemplate('list')}>Try the compact weekly list</button>}</div></div>}
        </section>
        <section className="panel design-panel" {...panelProps('design','Design and export')}><div className="panel-heading"><div><span className="step">{compact ? '02' : '03'}</span><h2>Design</h2></div><SlidersHorizontal size={17}/></div>
          {compact && <div className="design-preview-bar">
            <button type="button" className="design-preview-thumb" aria-label="Open the full preview" onClick={() => setMobileTab('preview')} style={{ aspectRatio: `${dims.width} / ${dims.height}` }}>{previewUrl ? <img src={previewUrl} alt=""/> : <LoaderCircle size={16} className="spinning"/>}</button>
            <div className="design-preview-info">
              <div className="preview-output-switch" role="group" aria-label="Design output">
                <button type="button" aria-pressed={!isDaily} aria-label="Weekly schedule" onClick={() => setPreviewKind('weekly')}>Weekly</button>
                <button type="button" aria-pressed={isDaily} aria-label="Daily Stories" onClick={() => setPreviewKind('daily')}>Daily</button>
              </div>
              <p>{rendering ? 'Updating…' : !selected.length ? 'Choose events to fill the design' : isDaily ? `${dailyDay ? readableDay(dailyDay.day, { weekday: 'short' }) : 'No dates'} · slide ${currentPage + 1} of ${previewPages?.length || 1}` : `${formatName(project.format)} · ${previewPages?.length || 1} slide${previewPages?.length === 1 ? '' : 's'}`}</p>
            </div>
          </div>}
          <div className="design-scroll">
          <div className="control-section"><div className="control-label"><span>Colour palette</span><PaletteIcon size={14}/></div><div className="palette-grid">{Object.entries(PALETTES).map(([key,p]) => <button key={key} className={`palette-choice ${project.palette===key?'active':''}`} aria-label={`${p.name} palette`} aria-pressed={project.palette===key} onClick={() => update({ palette:key })}><span className="palette-sample" style={{background:p.paper}}><span style={{background:p.accent}}/>{project.palette===key && <span className="palette-check"><Check size={10}/></span>}</span><small>{p.name}</small></button>)}<button className={`palette-choice ${project.palette==='custom'?'active':''}`} aria-label="Custom palette" aria-pressed={project.palette==='custom'} onClick={() => update({ palette:'custom' })}><span className="palette-sample custom"><Plus size={16}/></span><small>Custom</small></button></div>{project.palette === 'custom' && <div className="custom-colors">{(['paper','ink','accent','badgeInk'] as (keyof Palette)[]).map(key => <label key={key}><input type="color" value={project.customPalette[key]} aria-label={`Custom ${key} color`} onChange={e => update({ customPalette: { ...project.customPalette,[key]:e.target.value } })}/><span>{{paper:'Background',ink:'Text',accent:'Accent',badgeInk:'Day labels'}[key as string]}</span></label>)}</div>}</div>
          <div className="output-settings-heading"><span>{isDaily ? 'Daily Stories' : 'Weekly schedule'}</span><button className="text-button" onClick={() => setPreviewKind(isDaily ? 'weekly' : 'daily')}>{isDaily ? 'Weekly settings' : 'Daily Story settings'}<ChevronRight size={13}/></button></div>
          {isDaily ? <div className="control-section"><div className="paper-sheet-control"><span>Paper sheet</span><PaperSheetSwitch project={project} update={update}/></div><label className="toggle-row"><span>Daily event times</span><input type="checkbox" checked={project.dailyShowTime} onChange={e=>update({dailyShowTime:e.target.checked})}/><span className="toggle"/></label><label className="toggle-row"><span>Daily descriptions</span><input type="checkbox" checked={project.dailyShowDescription} onChange={e=>update({dailyShowDescription:e.target.checked})}/><span className="toggle"/></label><p className="control-note">Daily Stories are always 1080 × 1920, with a cover and one slide per event.</p></div> : <>
          <div className="control-section template-section"><div className="control-label"><span>Schedule style</span></div><div className="template-switch"><button aria-pressed={project.template==='cards'} className={project.template==='cards'?'active':''} onClick={()=>switchTemplate('cards')}><strong>Original cards</strong><small>Textured date badges</small></button><button aria-pressed={project.template==='list'} className={project.template==='list'?'active':''} onClick={()=>switchTemplate('list')}><strong>Weekly list</strong><small>Seven days · compact bullets</small></button></div></div>
          <div className="control-section"><div className="control-label"><span>Format</span></div><div className="format-grid">{([['portrait','Post','4:5'],['story','Story','9:16'],['original','Original','Artwork']] as const).map(([format,name,ratio]) => <button key={format} aria-pressed={project.format === format} className={project.format === format ? 'active' : ''} onClick={() => update({ format })}><span className={`format-icon ${format}`}/><strong>{name}</strong><small>{ratio}</small>{project.format===format && <Check size={12}/>}</button>)}</div></div>
          <div className="control-section"><label className="toggle-row"><span>Weekly event times</span><input type="checkbox" checked={project.showTime} onChange={e=>update({showTime:e.target.checked})}/><span className="toggle"/></label><label className="toggle-row"><span>Weekly descriptions</span><input type="checkbox" checked={project.showDescription} onChange={e => update({ showDescription:e.target.checked })}/><span className="toggle"/></label><label className="toggle-row"><span>Skip empty dates</span><input type="checkbox" checked={project.hideEmptyDays} onChange={e=>update({hideEmptyDays:e.target.checked})}/><span className="toggle"/></label></div>
          {project.template==='cards' && <details className="control-section layout-controls"><summary>Spacing & date badges</summary><label className="position-control"><span>Heading position<output>{project.headingOffset === 0 ? 'Default' : `${project.headingOffset > 0 ? '+' : ''}${project.headingOffset}%`}</output></span><input type="range" aria-label="Heading position" min="-2" max="1" step="0.1" value={project.headingOffset} onChange={e=>update({headingOffset:Number(e.target.value)})}/></label><label className="position-control"><span>Month badge position<output>{project.stampOffset === 0 ? 'Default' : `${project.stampOffset > 0 ? '+' : ''}${project.stampOffset}%`}</output></span><input type="range" aria-label="Month badge position" min="-2" max="1" step="0.1" value={project.stampOffset} onChange={e=>update({stampOffset:Number(e.target.value)})}/></label><div className="range-labels"><span>Move up</span><span>Move down</span></div><label className="position-control"><span>Day badge height<output>{Math.round(project.badgeHeight*100)}%</output></span><input type="range" aria-label="Day badge height" min="1" max="1.5" step="0.05" value={project.badgeHeight} onChange={e=>update({badgeHeight:Number(e.target.value)})}/></label><button className="text-button" onClick={()=>update({headingOffset:0,stampOffset:0,badgeHeight:1.2})}>Reset spacing</button></details>}
          <div className="capacity-card"><div className="control-label"><span>Layout capacity</span><span>{result?.pages.length || 1} / 10 slides</span></div>{result?.capacity.map(c=><div className="capacity-row" key={c.day} title={`${Math.round(c.used)} / ${Math.round(c.available)} px on slide 1 · approximately ${c.typicalLimit} short events per slide`}><span>{dayLabel(c.day)} {Number(c.day.slice(8))}</span><div className="capacity-track"><span style={{width:`${Math.min(100,c.used/c.available*100)}%`}}/></div><span>{c.events} event{c.events === 1 ? '' : 's'}{c.slides > 1 ? ` · ${c.slides} slides` : ''}</span></div>)}<p>Extra events flow to another slide; oversized entries block export.</p></div>
          </>}
          <div className="output-settings-heading"><span>Both outputs</span></div>
          <div className="control-section"><label className="toggle-row"><span>Event titles</span><input type="checkbox" checked={project.showTitle} onChange={e=>update({showTitle:e.target.checked})}/><span className="toggle"/></label><label className="toggle-row"><span>Locations</span><input type="checkbox" aria-label="Show locations" checked={project.showLocation} onChange={e => update({ showLocation:e.target.checked })}/><span className="toggle"/></label><div className="text-size-label"><span>Text size</span><span>{project.textScale !== 1 && <button className="text-button" onClick={() => update({ textScale: 1 })}>Reset</button>}{Math.round(project.textScale*100)}%</span></div><input type="range" min="0.75" max="1.4" step="0.05" value={project.textScale} aria-label="Text size" onChange={e => update({textScale:Number(e.target.value)})}/><div className="range-labels"><span>Smaller</span><span>Larger</span></div><p className="control-note">Use an event’s pencil to edit or hide individual fields.</p></div>
          <div className="control-section local-font-control"><div><span>Display font</span><small>{dateFontName || 'Original lettering'}</small></div><button className="button secondary compact" onClick={() => fontRef.current?.click()}>{dateFontName ? 'Change' : 'Use a local font'}</button>{dateFontName && <button className="text-button" onClick={() => { clearDateFont(); setDateFontName(''); setFontRevision(n => n + 1); }}>Remove font</button>}<input ref={fontRef} className="sr-only" type="file" accept=".otf,.ttf,.woff" aria-label="Local display font" onChange={e => void chooseDateFont(e.target.files?.[0])}/><p className="control-note">For headings and dates in both outputs, such as Salted. Font files stay in this browser.</p></div>
        </div><div className="export-footer"><Button className="primary export-main" disabled={weeklyDisabled && (!isDaily || dailyDisabled)} onClick={() => setModal('export')}><Download size={17}/>Export your design<ArrowUpRight size={17}/></Button><button className="caption-button" disabled={!selected.length} onClick={() => void copyCaption()}><Copy size={13}/>Copy Instagram caption</button></div></section>
        {compact && <section className="panel mobile-export-panel" {...panelProps('export','Export design')}>
          <div className="panel-heading"><div><span className="step">04</span><h2>Export</h2></div><span className="export-readiness">{rendering ? 'Updating…' : !selected.length ? 'No events yet' : packageIssue ? 'Needs a quick check' : 'Ready to download'}</span></div>
          <div className="mobile-export-scroll">
            {!selected.length ? <div className="empty-state"><Download size={28}/><h3>Your design starts with events</h3><p>Choose events, adjust the design, then download your image here.</p><Button className="primary" onClick={() => setMobileTab('events')}>Choose events</Button></div> : <>
              {exportOptions}
            </>}
          </div>
        </section>}
      </div>

    </main>
    <WorkspaceTabs active={mobileTab} onChange={setMobileTab} count={selected.length}/>
    {toast && <div className="toast" role="status"><Check size={16}/><span>{toast.text}</span>{toast.action && <button className="toast-action" onClick={() => { toast.action?.run(); setToastState(null); }}>{toast.action.label}</button>}<button className="icon-button" aria-label="Dismiss notification" onClick={() => setToastState(null)}><X size={15}/></button></div>}
    {editing && <EventEditor event={editing} project={project} daily={isDaily} onClose={() => setEditing(null)} onSave={edit => { const original = [...project.events,...project.manualEvents].find(e => e.id === editing.id) ?? editing; const placed = { ...original, start: edit.start ?? original.start, end: edit.end ?? original.end, allDay: edit.allDay ?? original.allDay }; const shown = days.some(day => eventOnDay(placed,day,project.timezone)); setProject(p => ({ ...p, edits:{ ...p.edits,[editing.id]:edit } })); setEditing(null); setToast(shown ? 'Event updated in your design.' : `Event moved to ${readableDay(dateKey(placed.start,project.timezone),{weekday:'short',year:'numeric'})}. Change the week to see it.`); }} onRestore={() => { setProject(p => { const edits = { ...p.edits }; delete edits[editing.id]; return { ...p,edits }; }); setEditing(null); }} onDelete={editing.manual ? () => { setProject(p => ({ ...p, manualEvents:p.manualEvents.filter(e=>e.id!==editing.id), selected:p.selected.filter(id=>id!==editing.id) })); setEditing(null); } : undefined}/>}
    {modal==='source' && <SourceDialog source={project.source} onClose={() => setModal(null)} onSave={source => { update({source,events:[],fetchedAt:null,fetchedRange:''}); setCategory('All'); setOriginFilter('All'); setDayFocus('all'); setModal(null); }}/>} 
    {modal==='manual' && <ManualDialog day={days[0]} timezone={project.timezone} onClose={() => setModal(null)} onSave={event => { setProject(p => ({ ...p, manualEvents:[...p.manualEvents,event], selected:[...p.selected,event.id] })); setModal(null); setToast('Your event has been added to the design.'); }}/>} 
    {modal==='preview' && <Modal title="Your design, up close" subtitle={`${dims.width} × ${dims.height} px · Slide ${currentPage+1} of ${previewPages?.length || 1}`} onClose={() => setModal(null)} wide><div className="large-preview">{previewUrl && <img src={previewUrl} alt={`Enlarged ${previewTitle}`}/>}</div></Modal>}
    {modal==='export' && <Modal title="Export design" subtitle="Download the full media package or a single design." onClose={() => { if (!exporting) setModal(null); }}>{exportOptions}</Modal>}
    {modal==='week' && <Modal title="Choose week" subtitle={`${rangeLabel(days)} · Pacific time`} onClose={() => setModal(null)}><div className="week-options"><div className="week-navigation"><button className="button secondary" aria-label="Previous week" onClick={() => setWeek(addDays(project.week,-7))}><ChevronLeft size={18}/></button><Button className="secondary" onClick={() => setWeek(dateKey(new Date(),project.timezone))}>This week</Button><button className="button secondary" aria-label="Next week" onClick={() => setWeek(addDays(project.week,7))}><ChevronRight size={18}/></button></div><label className="field-label">Week starting<input type="date" value={project.week} aria-label="Week starting" onChange={e => setWeek(e.target.value)}/><small>Pick any date. The schedule starts on that week’s Monday.</small></label><Button className="primary full" onClick={() => setModal(null)}>Done</Button></div></Modal>}
    {modal==='project' && <Modal title="Your project" subtitle={saveError || 'Saved automatically on this device.'} onClose={() => setModal(null)}><div className="project-menu"><Button className="secondary full" onClick={() => { setModal(null); importRef.current?.click(); }}><FolderOpen size={18}/>Open project</Button><Button className="secondary full" onClick={() => { saveProject(); setModal(null); }}><Download size={18}/>Save project</Button><Button className="secondary full" onClick={() => setModal('help')}><CircleHelp size={18}/>How Media Studio works</Button><p>Save a project backup to continue on another device. Your selections and edits stay together.</p><div className="version-info"><span>Version <a href={`${APP_BUILD.repository}/commit/${APP_BUILD.commit}`} target="_blank" rel="noreferrer">{APP_BUILD.commit.slice(0, 7)}</a> · {new Date(APP_BUILD.builtAt).toLocaleDateString(undefined, { month: 'short', day: 'numeric', year: 'numeric' })}</span><button className="text-button" disabled={appUpdate.status === 'checking' || appUpdate.status === 'updating'} onClick={async () => { const result = await appUpdate.check(); if (result === 'current') setToast('You have the latest version.'); else if (result === 'offline') setToast('Connect to the internet to check for updates.'); }}>{appUpdate.status === 'checking' ? 'Checking…' : appUpdate.status === 'available' ? 'Update ready' : 'Check for updates'}</button></div></div></Modal>}
    {modal==='help' && <Modal title="Media Studio help" subtitle="A small studio for sharing what’s happening around campus." onClose={() => setModal(null)}><div className="help-content"><div><span className="step">01</span><p><strong>Pick your week and events.</strong> The public calendar syncs automatically. Select what matters, or add your own event with the + button.</p></div><div><span className="step">02</span><p><strong>Make it sound like you.</strong> Edit any title, venue, displayed time, or description using its pencil. Simplify makes a shorter first-sentence summary; you have the final say.</p></div><div><span className="step">03</span><p><strong>Choose a style and export.</strong> Original cards keep the textured artwork. Weekly list uses compact bullets and supports all seven days. Post and Story use Instagram dimensions. Original preserves the supplied Figma proportions. Extra events flow to additional slides. Preview Daily Stories for a dated cover and one slide per event. Export the weekly and daily designs in one ZIP. Very long entries need a shorter edit before export.</p></div><div className="info-box"><ShieldCheck size={18}/><p>Edits save in this browser. Save project downloads a portable backup; Open project restores it. Refreshing the calendar preserves your edits. Calendar data is read directly from its public API; nothing is published back.</p></div><p className="small-note">The original decorative artwork and layout come from your supplied SVGs. Month, year, and date labels use local fonts to support any date. Date chips browse events without changing the design. Use each day’s In design checkbox to hide it, or enable Skip empty dates. The remaining date boxes expand automatically. Capacity is calculated from the text that is visible in each event.</p></div></Modal>}
  </div>;
}

function EventEditor({ event, project, daily, onClose, onSave, onRestore, onDelete }: { event: CalendarEvent; project: Project; daily: boolean; onClose: () => void; onSave: (edit: EventEdit) => void; onRestore: () => void; onDelete?: () => void }) {
  const existing = project.edits[event.id] || {};
  const [edit,setEdit] = useState<EventEdit>({ title:existing.title ?? event.title, description:existing.description ?? event.description, location:existing.location ?? event.location, timeLabel:existing.timeLabel, showTitle:existing.showTitle, showTime:existing.showTime, showLocation:existing.showLocation, showDescription:existing.showDescription });
  const defaults = { showTitle: project.showTitle, showLocation: project.showLocation, showTime: daily ? project.dailyShowTime : project.showTime, showDescription: daily ? project.dailyShowDescription : project.showDescription };
  const original = [...project.events,...project.manualEvents].find(e => e.id === event.id) ?? event;
  const [timing,setTiming] = useState<EventTiming>(() => eventTiming({ start: existing.start ?? original.start, end: existing.end ?? original.end, allDay: existing.allDay ?? original.allDay }, project.timezone));
  const timePreview = (() => { try { return formatTime({ ...original, ...timingToIso(timing, project.timezone) }, undefined, project.timezone); } catch { return formatTime(event, undefined, project.timezone); } })();
  const [error,setError] = useState('');
  function submit(e:FormEvent) {
    e.preventDefault();
    if (!edit.title?.trim()) { setError('Give this event a title before saving.'); return; }
    try {
      const when = timingToIso(timing, project.timezone);
      const same = (a: string, b: string) => Date.parse(a) === Date.parse(b);
      const moved = !same(when.start, original.start) || !same(when.end, original.end) || when.allDay !== original.allDay;
      onSave({ ...edit, start: moved ? when.start : undefined, end: moved ? when.end : undefined, allDay: moved ? when.allDay : undefined });
    } catch (err) { setError(err instanceof Error ? err.message : 'Check the event date and time.'); }
  }
  return <Modal title="Edit event" subtitle="Edit the content, date, time, or field visibility for this event in both outputs." onClose={onClose}><form className="dialog-form" onSubmit={submit}><div className="field-visibility"><span>Visible fields</span>{([ ['showTitle','Title'],['showTime','Time'],['showLocation','Location'],['showDescription','Description']] as const).map(([key,label])=><label key={key}><input type="checkbox" aria-label={`Show event ${label.toLowerCase()}`} checked={edit[key] ?? defaults[key]} onChange={e=>setEdit({...edit,[key]:e.target.checked})}/>{label}</label>)}</div><div className="editor-source"><span className="event-category">{categoryLabel(event)}</span><span>{original.manual ? '' : 'Source: '}{readableDay(dateKey(original.start,project.timezone),{year:'numeric'})} · {formatTime(original,undefined,project.timezone)}</span>{safeUrl(event.url) && <a href={safeUrl(event.url)} target="_blank" rel="noreferrer">View source<ExternalLink size={12}/></a>}</div><label className="field-label">Event title<input required maxLength={400} value={edit.title} onChange={e=>setEdit({...edit,title:e.target.value})}/></label><label className="field-label">Location<input maxLength={400} value={edit.location} onChange={e=>setEdit({...edit,location:e.target.value})}/></label><TimingFields value={timing} timezone={project.timezone} onChange={value=>{setTiming(value);setError('');}}/><label className="field-label">Display time <span className="optional">optional override</span><input maxLength={120} value={edit.timeLabel ?? ''} placeholder={timePreview} onChange={e=>setEdit({...edit,timeLabel:e.target.value || undefined})}/><small>Leave blank to use the date and time above. Use this for wording like “Doors 7pm”.</small></label><label className="field-label">Description<textarea aria-label="Description" rows={4} maxLength={12000} value={edit.description} onChange={e=>setEdit({...edit,description:e.target.value})}/></label><div className="editor-description-actions"><Button className="secondary compact" onClick={()=>setEdit({...edit,description:simplifyText(edit.description || '')})}><Sparkles size={14}/>Simplify description</Button><span className="small-note">Local text summary</span></div>{error && <p role="alert" className="form-error">{error}</p>}<div className="dialog-footer"><button type="button" className="text-button" onClick={onRestore}><RefreshCw size={13}/>Restore original</button>{onDelete && <button type="button" className="icon-button danger" aria-label="Delete custom event" onClick={onDelete}><Trash2 size={16}/></button>}<Button className="primary" type="submit"><Check size={15}/>Save edits</Button></div></form></Modal>;
}
function SourceDialog({ source,onClose,onSave }: { source:Source; onClose:()=>void; onSave:(s:Source)=>void }) {
  const [draft,setDraft] = useState(source); const [error,setError] = useState('');
  function submit(e:FormEvent) { e.preventDefault(); if (!safeUrl(draft.url)) { setError('Enter a valid http:// or https:// API URL.'); return; } onSave({...draft,id:draft.url===source.url?source.id:`source-${crypto.randomUUID()}`,name:draft.name.trim() || 'Calendar'}); }
  return <Modal title="Connect a calendar" subtitle="A public REST API is all you need. No account or API key." onClose={onClose}><form className="dialog-form" onSubmit={submit}><label className="field-label">Calendar name<input value={draft.name} maxLength={80} onChange={e=>setDraft({...draft,name:e.target.value})} required/></label><label className="field-label">API type<select value={draft.provider} onChange={e=>setDraft({...draft,provider:e.target.value as Source['provider']})}><option value="unbc">UNBC / Campus Manager</option><option value="tribe">WordPress · The Events Calendar</option><option value="json">Generic JSON events</option></select></label><label className="field-label">Events API URL<input type="url" required value={draft.url} onChange={e=>setDraft({...draft,url:e.target.value})} placeholder="https://example.com/wp-json/…/events"/></label><div className="info-box"><Link2 size={17}/><p>Use an events API endpoint, such as <code>/wp-json/unbc-events/v1/events/</code> or <code>/wp-json/tribe/events/v1/events</code>. The website must allow cross-origin browser requests.</p></div>{draft.provider==='json' && <div className="json-help"><p>Return an array, or <code>{'{ "events": […] }'}</code>. Each event needs:</p><pre>{'{\n  "id": "event-1",\n  "title": "Campus night",\n  "start": "2026-10-23T18:00:00-07:00",\n  "end": "2026-10-23T20:00:00-07:00",\n  "location": "Student centre",\n  "category": "Campus"\n}'}</pre><p>Use ISO timestamps with an explicit offset or Z. Optional: description, allDay, status, url.</p></div>}{error && <p className="form-error" role="alert">{error}</p>}<div className="dialog-footer"><Button className="secondary" onClick={onClose}>Cancel</Button><Button className="primary" type="submit"><Link2 size={15}/>Connect calendar</Button></div></form></Modal>;
}
function ManualDialog({day,timezone,onClose,onSave}:{day:string;timezone:string;onClose:()=>void;onSave:(e:CalendarEvent)=>void}) {
  const [title,setTitle]=useState(''),[description,setDescription]=useState(''),[location,setLocation]=useState(''),[timing,setTiming]=useState<EventTiming>({date:day,endDate:day,start:'12:00',end:'13:00',allDay:false}),[error,setError]=useState('');
  function submit(e:FormEvent){e.preventDefault();try{if(!title.trim())throw new Error('Give your event a title.');const when=timingToIso(timing,timezone);onSave({id:`manual:${crypto.randomUUID()}`,sourceId:'manual',title:cleanText(title),description:cleanText(description),start:when.start,end:when.end,allDay:when.allDay,location:cleanText(location),category:'Your events',url:'',status:'scheduled',cost:'',manual:true});}catch(e){setError(e instanceof Error?e.message:'Check the event details.');}}
  return <Modal title="Add event" subtitle={`Create your own event. All times are in ${timezone}.`} onClose={onClose}><form className="dialog-form" onSubmit={submit}><label className="field-label">Event title<input required value={title} maxLength={400} placeholder="Give your event a name" onChange={e=>setTitle(e.target.value)}/></label><TimingFields value={timing} timezone={timezone} onChange={setTiming}/><label className="field-label">Location<input value={location} maxLength={400} placeholder="Where’s it happening?" onChange={e=>setLocation(e.target.value)}/></label><label className="field-label">Description <span className="optional">optional</span><textarea rows={3} value={description} maxLength={12000} onChange={e=>setDescription(e.target.value)}/></label>{error && <p className="form-error" role="alert">{error}</p>}<div className="dialog-footer"><Button className="secondary" onClick={onClose}>Cancel</Button><Button className="primary" type="submit"><Plus size={15}/>Add to design</Button></div></form></Modal>;
}
function TimingFields({ value, timezone, onChange }: { value: EventTiming; timezone: string; onChange: (value: EventTiming) => void }) {
  const set = (patch: Partial<EventTiming>) => onChange({ ...value, ...patch });
  return <fieldset className="timing-fields"><legend>Date &amp; time <span className="optional">{timezone === TIMEZONE ? "Pacific time" : timezone}</span></legend><div className="field-grid"><label className="field-label">Start date<input type="date" required value={value.date} onChange={e=>{const date=e.target.value;if(!date)return;const shift=Math.round((Date.parse(`${date}T12:00:00Z`)-Date.parse(`${value.date}T12:00:00Z`))/864e5);set({date,endDate:value.endDate>=value.date?addDays(value.endDate,shift):date});}}/></label><label className="field-label">End date<input type="date" required value={value.endDate} min={value.date} onChange={e=>e.target.value && set({endDate:e.target.value})}/></label></div><label className="simple-checkbox"><input type="checkbox" checked={value.allDay} onChange={e=>set({allDay:e.target.checked})}/>All-day event</label>{!value.allDay && <div className="field-grid"><label className="field-label">Starts<input type="time" required value={value.start} onChange={e=>e.target.value && set({start:e.target.value})}/></label><label className="field-label">Ends<input type="time" required value={value.end} onChange={e=>e.target.value && set({end:e.target.value})}/></label></div>}</fieldset>;
}
