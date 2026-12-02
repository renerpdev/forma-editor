import {readPersonal,savePersonal} from './personalDraft';
import { canDesign, canManageSiteSettings, canPublish, canUseAi, siteEditorMode, type Role, type EditorMode } from '../shared/roles';
import { RestrictedEditor } from './RestrictedEditor';
import { assistantElement } from '../shared/assistant';
import { FormaAssistant } from './FormaAssistant';
import { staleDesign } from './designAssistantContext';
import './publishing.css';
import './comments.css';
import './variables.css';
import './interactions.css';
import './cms.css';
import './styleInspector.css';
import './elementMenu.css';
import './assets.css';
import './pages.css';
import './editorTools.css';
import {api,cloudUser,cloudSync,onCloud,syncNow,syncStatus} from './cloudClient';
import {applyBackupSettings, backupSettings, sanitizeDocument} from './workspace';
import 'grapesjs/dist/css/grapes.min.css';
import { appendWidgetItem } from './elementBlocks';
import { useCallback, useEffect, useImperativeHandle, useLayoutEffect, useMemo, useRef, useState, type CSSProperties, type DragEvent, type ReactNode, type Ref } from 'react';
import type { Component as CoreComponent, ComponentDefinition, Editor, Selector } from 'grapesjs';
import { AppWindow, ChevronRight, CircleHelp, Code2, Component as ComponentIcon, Copy, Database, Download, ExternalLink, File, HardDrive, Keyboard, MessageSquareText, MousePointer2, Play, Redo2, Search, Settings, ShieldCheck, Undo2, X } from 'lucide-react';
import { Canvas } from './Canvas';
import { CanvasToolbar } from './CanvasToolbar';
import { addedLargeDevices, defaultLargeDevices, deviceForWidth, largeDevices, type LargeDevice } from '../shared/breakpoints';
import { useCanvasSettings, useCanvasShortcuts, type ChangeCanvasSettings } from './useCanvasSettings';
import type { CanvasSettings, CanvasSize } from './canvasSettings';
import { canNestComponent, componentDefinition, componentSelectionTarget } from './componentEditing';
import { useComponentWorkspace } from './useComponentWorkspace';
import { useComponentSelection } from './useComponentSelection';
import { ComponentBreadcrumb } from './ComponentBreadcrumb';
import { VariantName, type VariantNameSurface, type VariantNameTarget, type VariantNaming } from './VariantName';
import { addComponentVariant, componentVariants, instanceVariant, projectVariant, removeComponentVariant, renameComponentVariant, setInstanceVariant, updateVariantStyles, variantRules, variantTarget } from './componentVariants';
import { CommentsPanel } from './CommentsPanel';
import { noComments, postComment, replyToComment, resolveComment, threadMentionsUser, type CommentFocus, type CommentThread } from './comments';
import type { CommentLocation } from '../shared/commentMentions';
import { useElementActions } from './ElementActions';
import { canEditChildren, copyPageDesign, createSharedComponent, definitionFits, duplicateElement, elementName, removeElement, validClass } from './elementEdits';
import { collectionTarget, listType, owningList, templateComponent } from './collectionList';
import { CmsWorkspace, type CmsNavigation } from './CmsWorkspace';
import { Modal, NameDialog } from './Dialogs';
import { EditorMenu } from './EditorMenu';
import { PublishControls } from './PublishControls';
import { LoadingScreen } from './LoadingScreen';
import { publishingSite } from './publishingStore';
import { PageSwitcher } from './PageSwitcher';
import type { PagePanelActions } from './PagesPanel';
import { UnsavedDraft, type NavigationGuard } from './accountRoutes';
import { blankSite, readSite, readCachedSite, saveSite, withRecords, type SiteDocument } from './accountStore';
import { DeletePageDialog, FolderDialog, PageDialog } from './PageDialogs';
import { PageSettingsPanel, type PageSettingsPanelHandle } from './PageSettingsPanel';
import { isStaticPage, notFoundPath } from './pageLibrary';
import { Inspector, type InspectorTab } from './Inspector';
import { startStylePreview, writeStyleRules } from './stylePreview';
import { ElementInteractions, InteractionDetails, InteractionLibrary, UnselectedInteractions, type ChangeInteraction } from './InteractionPanels';
import { interactionsOf, makeInteraction, presets, siteInteractions, type InteractionEntry, type Preset, type Trigger } from './interactions';
import { MotionTimeline } from './MotionTimeline';
import { LayoutPicker } from './LayoutPicker';
import { LeftPanel, type LeftView } from './LeftPanel';
import { useEditorPanelLayout } from './editorPanelLayout';
import { collectionsOf, modeAttribute } from './designVariables';
import { applyVariableMode, editVariableCollections } from './variableEdits';
import { VariablesWorkspace } from './VariablesWorkspace';
import { AssetsPanel } from './AssetsPanel';
import { addImageAssets, assetEvents, imageAssets, readImageAsset, readImageFiles } from './assets';
import { StyleSelectorsPanel } from './StyleSelectorsPanel';
import type { SelectorUse } from './styleSelectors';
import { changeNode, componentById, createCore, elementSelector, exposeField, makeCoreBlock, makeCoreLayout, prepareProject, readNode, readProject, readStyleRules, removePage, savePage, siteClassNames, updateSite, updateStyles } from './core';
import { breakpoints, id, startDrag, type ContentProp, type Device, type DragItem, type ElementNode, type Page, type Position, type Project } from './model';
import { componentPreviewDocument, exportSite, pageRoute, previewSite, routesFor } from './render';
import { readExportApps, refreshExportApps } from './siteExportApps';
import { observeCanvasFrame } from './canvasFrame';
import { trackKeyboardFocus } from './keyboardFocus';
import { convertLegacy, createBackup, downloadBackup, parseBackup, verifyBackup, type Backup } from './workspace';
import { copyText } from './clipboard';
import type { MenuAction } from './ContextMenu';
import { CssPreviewDialog, EditorFindDialog, EditorHelpDialog, EditorShortcutsDialog, editorShortcut, type EditorFindItem } from './EditorTools';
import { controlTip } from './controlTip';

type Dialog =
  | { type: 'recovery' | 'folder' | 'quick-find' | 'shortcuts' | 'help' }
  | { type: 'css-preview'; css: string }
  | { type: 'component'; pageId: string; nodeId: string }
  | { type: 'delete-variant'; variantId: string }
  | { type: 'page'; folder?: string; sourceId?: string; template?: boolean }
  | { type: 'delete-page'; pageId: string }
  | { type: 'layout'; pageId: string; position: Position; location?: string };

const errorMessage = (error: unknown, fallback: string) => error instanceof Error ? error.message : fallback;
const previewRoleLabels = { marketer: 'Marketing', 'content-editor': 'Editor de contenido', reviewer: 'Revisor' } as const;
type PreviewRole = keyof typeof previewRoleLabels;

function applyImage(editor: Editor, component: CoreComponent, src: string) {
  const node = readNode(editor, component, true);
  if (node.kind !== 'img') return;
  changeNode(editor, component, node, (image) => {
    image.attrs.src = src;
    delete image.attrs.srcset;
    delete image.attrs.sizes;
  });
}

export interface AppProps {
  comment?: CommentLocation;
  initialMode?: EditorMode;
  accountMenu: ReactNode;
  siteId: string; siteName: string; role?: Role; navRef: Ref<NavigationGuard>;
  onDashboard: () => void; onSiteSettings: () => void; onTheme: () => void;
}

export function App(props: AppProps) {
  const role = props.role ?? (cloudUser() ? 'reviewer' : 'admin');
  const mode = siteEditorMode(role, props.initialMode);
  if (mode === 'review' || !canDesign(role))
    return <RestrictedEditor key={props.siteId + role + mode} siteId={props.siteId} siteName={props.siteName}
      mode={mode} role={role} comment={props.comment} navRef={props.navRef} accountMenu={props.accountMenu} onDashboard={props.onDashboard} onTheme={props.onTheme} />;
  return <DesignEditor key={props.siteId + role} {...props} role={role} initialMode={props.initialMode ? mode : undefined} />;
}

function DesignEditor({ siteId, siteName, role, initialMode, navRef, accountMenu, onDashboard, onSiteSettings, onTheme }: AppProps & { role: Role }) {
  const [mapsConfigured, setMapsConfigured] = useState<boolean | undefined>(() => cloudUser() ? undefined : false);
  useEffect(() => {
    if (!cloudUser()) return;
    const controller = new AbortController();
    const lookup = navigator.onLine ? refreshExportApps(siteId, controller.signal) : readExportApps(siteId).then(result => result.context);
    void lookup.then(context => {
      if (!controller.signal.aborted && context) setMapsConfigured(!!context.apps.googleMapsKey);
    }).catch(() => {});
    return () => controller.abort();
  }, [siteId]);
  const [mount, setMount] = useState<HTMLDivElement | null>(null);
  const [editor, setEditor] = useState<Editor | null>(null);
  const [opening, setOpening] = useState(true);
  const [documentRevision, setDocumentRevision] = useState(0);
  const [assetRevision, setAssetRevision] = useState(0);
  const [, setViewRevision] = useState(0);
  const [selectedView, setView] = useState<LeftView | null>(null);
  const { layout: panelLayout, change: changePanelLayout } = useEditorPanelLayout(cloudUser()?.id);
  const [commentsDrawerClosed, setCommentsDrawerClosed] = useState(false);
  const [commentFocus, setCommentFocus] = useState<CommentFocus | null>(null);
  const [showResolved, setShowResolved] = useState(false);
  const [onlyMentions,setOnlyMentions] = useState(false);
  const [variableCollection, setVariableCollection] = useState('base');
  const [inspectorTab, setInspectorTab] = useState<InspectorTab>('style');
  const [styleChoice, setStyleChoice] = useState<{ owner: string; selector?: Selector }>();
  const [editingMotion, setEditingMotion] = useState<{ pageId: string; cid: string; id: string } | null>(null);
  const [variantNameTarget, setVariantNameTarget] = useState<VariantNameTarget>();
  const [actionId, setActionId] = useState('');
  const [mode, setMode] = useState<'design' | 'cms'>(initialMode === 'cms' ? 'cms' : 'design');
  const [workspaceGeneration, setWorkspaceGeneration] = useState(0);
  const [cmsGeneration, setCmsGeneration] = useState(0);
  const [entrySlug, setEntrySlug] = useState<string>();
  const componentWorkspace = useComponentWorkspace(editor);
  const componentLevel = componentWorkspace.current;
  const scopeRoot = componentLevel?.root;
  const dedicated = !!componentLevel?.canvas;
  const previousComponentView = useRef<{view: LeftView | null; size: CanvasSize; expanded: boolean} | undefined>(undefined);
  const draggedDefinition = useRef<CoreComponent | undefined>(undefined);
  const [componentZoom, setComponentZoom] = useState<CanvasSettings['zoom']>('fit');
  const [resetViewKey, setResetViewKey] = useState(0);
  const [canvasSize, setCanvasSize] = useState<CanvasSize>({ width: breakpoints.desktop.width });
  const canvasWidth = canvasSize.width;
  const setCanvasWidth = useCallback((width: number) => setCanvasSize({ width }), []);
  const [scalePercent, setScalePercent] = useState(100);
  const canvasBar = useRef<HTMLDivElement>(null);
  const [expanded, setExpanded] = useState(false);
  const { settings: canvasSettings, change: changeCanvasSettings, error: canvasSettingsError } = useCanvasSettings(siteId);
  const visibleCanvasSettings = useMemo(() => dedicated ? { ...canvasSettings, zoom: componentZoom } : canvasSettings,
    [dedicated, canvasSettings, componentZoom]);
  const changeVisibleCanvasSettings: ChangeCanvasSettings = patch => {
    if (!dedicated) {
      if (typeof patch !== 'function' && patch.zoom !== undefined) setCanvasWidth(canvasWidth);
      return changeCanvasSettings(patch);
    }
    const { zoom, ...others } = typeof patch === 'function' ? patch(visibleCanvasSettings) : patch;
    if (zoom !== undefined) setComponentZoom(zoom);
    changeCanvasSettings(others);
  };
  const [preview, setPreview] = useState(false);
  const [rolePreview, setRolePreview] = useState<PreviewRole>();
  const openingRolePreview = useRef(false);
  const [dialog, setDialog] = useState<Dialog | null>(null);
  const [settingsPageId, setSettingsPageId] = useState<string>();
  const view = settingsPageId ? 'pages' : selectedView;
  const settingsPanel = useRef<PageSettingsPanelHandle>(null);
  const settingsDraft = useRef(false);
  const leavingSettings = useRef(false);
  const [toast, setToast] = useState('');
  const [saveStatus, setSaveStatus] = useState({ label: 'Abriendo el proyecto…', error: false });
  const [recovery, setRecovery] = useState<Backup>();
  const [importCandidate, setImportCandidate] = useState<Backup>();
  const [recovering, setRecovering] = useState(false);
  const [exporting, setExporting] = useState(false);

  const currentRevision = useRef<string | undefined>(undefined);
  const dirty = useRef(false);
  const editorBasis=useRef<Backup|undefined>(undefined);
  const pendingWrite = useRef<Promise<SiteDocument> | undefined>(undefined);
  const writeQueue = useRef<Promise<unknown>>(Promise.resolve());
  const saveTimer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const passedStartup = useRef(false);
  const paused = useRef(false);
  const publishing = useRef(false);
  const uploadGeneration = useRef(0);
  const toastTimer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const fileInput = useRef<HTMLInputElement>(null);
  const fallbackSiteName = useRef(siteName);
  fallbackSiteName.current = siteName;
  const cmsNavigation = useRef<CmsNavigation>(null);
  const variableOrigin = useRef<{ view: LeftView | null; resume?: () => void; focus: Element | null }>(undefined);

  function openVariables(resume?: () => void) {
    variableOrigin.current = { view, resume, focus: document.activeElement };
    setView('variables');
  }
  function closeVariables() {
    const origin = variableOrigin.current;
    variableOrigin.current = undefined;
    setView(origin?.view ?? null);
    if (origin?.resume) origin.resume();
    else requestAnimationFrame(() => {
      const button = origin?.focus instanceof HTMLElement && origin.focus.isConnected ? origin.focus :
        document.querySelector<HTMLButtonElement>('.rail-button[aria-label="Variables"]');
      button?.focus({ preventScroll: true });
    });
  }
  function selectPanel(next: LeftView | null) {
    if (next === 'pages' || next === 'comments') leaveComponents();
    if (next === 'comments') setExpanded(false);
    setCommentsDrawerClosed(false);
    setCommentFocus(null);
    if (view === 'variables' && !next) closeVariables();
    else {
      variableOrigin.current = undefined;
      setView(next);
    }
  }

  function afterPageSettings(action: () => void) {
    const panel = settingsPanel.current;
    if (!panel) { action(); return; }
    if (leavingSettings.current) return;
    leavingSettings.current = true;
    void panel.requestClose().then(closed => { if (closed) action(); })
      .catch(error => notify(errorMessage(error, 'No se pudo salir de los ajustes de página.')))
      .finally(() => { leavingSettings.current = false; });
  }

  function closePageSettings() {
    settingsDraft.current = false;
    setView('pages');
    setSettingsPageId(undefined);
  }
  function openPageSettings(pageId: string) {
    if (pageId === settingsPageId) {
      document.querySelector<HTMLElement>('#page-settings-panel button')?.focus();
      return;
    }
    afterPageSettings(() => {
      if (!editor?.Pages.get(pageId)) return;
      leaveComponents();
      setPreview(false);
      setMode('design');
      setExpanded(false);
      setView('pages');
      setSettingsPageId(pageId);
    });
  }

  const notify = useCallback((message: string) => {
    if (toastTimer.current) clearTimeout(toastTimer.current);
    setToast(message);
    toastTimer.current = setTimeout(() => setToast(''), 5000);
  }, []);

  useEffect(() => () => {
    if (toastTimer.current) clearTimeout(toastTimer.current);
  }, []);

  const persist = useCallback((backup: Backup, keep?: Backup) => {
    setSaveStatus({ label: 'Guardando…', error: false });
    const write = writeQueue.current.then(async()=>{
      const saved=await saveSite(siteId,backup,currentRevision.current,keep,editorBasis.current);
      if(cloudUser())editorBasis.current=backup;
      return saved;
    });
    pendingWrite.current = write;
    writeQueue.current = write.then((saved) => {
      currentRevision.current = saved.revision;
      setRecovery(saved.recovery);
      setSaveStatus({ label: 'Guardado en este navegador', error: false });
    }, (error: unknown) => {
      dirty.current = true;
      const message = errorMessage(error, 'Error de guardado local');
      setSaveStatus({ label: message, error: true });
      notify(message);
    });
    return write;
  }, [siteId, notify]);

  const flush = useCallback(async () => {
    if (saveTimer.current) clearTimeout(saveTimer.current);
    saveTimer.current = null;
    if (!editor || !passedStartup.current || paused.current) return;
    if (dirty.current) {
      dirty.current = false;
      await persist(createBackup(editor));
    } else await pendingWrite.current;
  }, [editor, persist]);

  const saveEditing = useCallback(async () => {
    if (recovering || paused.current) throw new Error('Espera a que termine la operación de respaldo.');
    if (document.activeElement instanceof HTMLElement) document.activeElement.blur();
    const textView = editor?.getSelected()?.getView() as { rteEnabled?: boolean; disableEditing?: () => Promise<void> } | undefined;
    if (textView?.rteEnabled) await textView.disableEditing?.();
    await flush();
    while (passedStartup.current && dirty.current && !paused.current) await flush();
  }, [editor, flush, recovering]);
  useImperativeHandle(navRef, () => ({
    async beforeLeave(discardDraft) {
      if (publishing.current) throw new Error('Espera a que termine el envío de la publicación.');
      if (!discardDraft && settingsDraft.current) throw new UnsavedDraft();
      if (cmsNavigation.current?.confirmLeave() === false) return false;
      await saveEditing();
    },
  }), [saveEditing]);

  useEffect(() => {
    if (!mount) return;
    let cancelled = false;
    let instance: Editor | undefined;
    passedStartup.current = false;
    setOpening(true);
    void (async () => {
      try {
        const stored = await readSite(siteId);
        if (cancelled) return;
        if (!stored) throw new Error('No se encontró el guardado de este sitio.');
        currentRevision.current = stored.revision;
        setRecovery(stored.recovery);
        if (stored.loadError) throw new Error(stored.loadError);
        verifyBackup(stored.current);
        instance = createCore(mount, cloudUser() ? sanitizeDocument(stored.current.data) : stored.current.data);
        // The mounted editor applies projectData on load. Its initial placeholder
        // must never become the merge baseline or generate a local edit.
        await new Promise<void>(ready => instance!.onReady(ready));
        if (cancelled) return;
        if(cloudUser())editorBasis.current=createBackup(instance);
        if (!instance.Pages.getAll().some(page => page.getMainComponent().get('formaPage')?.path === '/'))
          throw new Error('El guardado está incompleto.');
        instance.UndoManager.clear();
        instance.clearDirtyCount();
        setSaveStatus({ label: 'Guardado en este navegador', error: false });
        passedStartup.current = true;
      } catch (error) {
        if (cancelled) return;
        instance?.destroy();
        instance = createCore(mount, convertLegacy(blankSite(fallbackSiteName.current)).data);
        passedStartup.current = false;
        setSaveStatus({ label: errorMessage(error, 'Error de recuperación local'), error: true });
        notify('Abre un respaldo editable para recuperar el proyecto.');
      }
      if (cancelled || !instance) return;
      setEditor(instance);
      instance.onReady(() => { if (!cancelled) setOpening(false); });
    })().catch(cause => {
      if (cancelled) return;
      setOpening(false);
      setSaveStatus({ label: errorMessage(cause, 'No se pudo abrir el editor.'), error: true });
      notify('No se pudo abrir el editor. Puedes volver al dashboard para recuperar el sitio.');
    });
    return () => {
      cancelled = true;
      instance?.destroy();
    };
  }, [mount, notify, siteId]);

  useEffect(() => {
    if (!editor) return;
    let frame = 0;
    const refreshDocument = () => {
      cancelAnimationFrame(frame);
      frame = requestAnimationFrame(() => setDocumentRevision((count) => count + 1));
    };
    const refreshView = () => {
      const owner = editor.getSelected()?.cid;
      setStyleChoice(current => current && current.owner !== owner ? undefined : current);
      setViewRevision((count) => count + 1);
    };
    const savePending = () => { void flush().catch(() => {}); };
    const changed = () => {
      refreshDocument();
      if (paused.current || !passedStartup.current || componentWorkspace.transitioning.current) return;
      dirty.current = true;
      if (saveTimer.current) clearTimeout(saveTimer.current);
      saveTimer.current = setTimeout(savePending, 400);
    };
    const visibility = () => { if (document.visibilityState === 'hidden') savePending(); };
    const assetsChanged = () => {
      setAssetRevision(count => count + 1);
      changed();
    };
    const pickImage = (component: CoreComponent) => {
      editor.select(component);
      setInspectorTab('settings');
      setEditingMotion(null);
      if (!component.getAttributes()['data-forma-bind-src']) setView('assets');
    };
    const structureChanged = (_: CoreComponent, options?: { temporary?: boolean }) => {
      if (!options?.temporary) changed();
    };
    const dropped = (_: DataTransfer | null | undefined, result: CoreComponent | CoreComponent[]) => {
      const model = Array.isArray(result) ? result[0] : result;
      if (!model) return;
      const key = model.get('formaMoveNode');
      if (typeof key !== 'string') {
        editor.select(model);
        if (['forma-custom-element', 'forma-code-embed', 'forma-youtube'].includes(model.getType())) setInspectorTab('settings');
        return;
      }
      const parent = model.parent();
      const root = componentWorkspace.trail.current.at(-1)?.root ?? editor.getWrapper();
      const source = root && componentById(root,key);
      const at = model.index();
      model.remove();
      if (source && parent && editor.Components.canMove(parent, source, at).result) {
        source.move(parent, { at: source.parent() === parent && source.index() < at ? at - 1 : at });
        editor.select(source);
      }
    };
    const documentEvents = 'update undo redo page:add page:remove styleable:change component:update:classes component:update:attributes component:update:custom-name component:update:tagName component:update:content component:update:formaCode selector:update component:update:formaSite component:update:formaPage component:update:formaInteractions component:update:formaComments forma:site:update forma:component:update';
    editor.on(documentEvents, changed);
    const cssRules = editor.Css.getAll();
    cssRules.on('add remove reset change', refreshDocument);
    editor.on('selector:add selector:remove', refreshDocument);
    editor.on(assetEvents, assetsChanged);
    editor.on('forma:asset:pick', pickImage);
    editor.on('component:add component:remove', structureChanged);
    editor.on('component:selected component:deselected page:select load', refreshView);
    editor.on('canvas:drop', dropped);
    window.addEventListener('pagehide', savePending);
    document.addEventListener('visibilitychange', visibility);
    return () => {
      cancelAnimationFrame(frame);
      if (saveTimer.current) clearTimeout(saveTimer.current);
      editor.off(documentEvents, changed);
      cssRules.off('add remove reset change', refreshDocument);
      editor.off('selector:add selector:remove', refreshDocument);
      editor.off(assetEvents, assetsChanged);
      editor.off('forma:asset:pick', pickImage);
      uploadGeneration.current += 1;
      editor.off('component:add component:remove', structureChanged);
      editor.off('component:selected component:deselected page:select load', refreshView);
      editor.off('canvas:drop', dropped);
      window.removeEventListener('pagehide', savePending);
      document.removeEventListener('visibilitychange', visibility);
    };
  }, [editor, flush]);

  useEffect(() => {
    const keydown = (event: KeyboardEvent) => {
      if (event.defaultPrevented || rolePreview) return;
      if (event.key === 'Escape' && preview && !dialog) setPreview(false);
      if ((event.ctrlKey || event.metaKey) && event.key.toLowerCase() === 's' && editor && !paused.current) {
        event.preventDefault();
        if (settingsPanel.current) { document.querySelector<HTMLFormElement>('#page-settings-panel form')?.requestSubmit(); return; }
        if (passedStartup.current) dirty.current = true;
        void flush().catch(() => {});
      }
    };
    window.addEventListener('keydown', keydown);
    return () => window.removeEventListener('keydown', keydown);
  }, [preview, rolePreview, dialog, editor, flush]);

  const initial = useMemo(() => blankSite(siteName), [siteName]);
  const project = useMemo(() => editor ? readProject(editor, { classRules: false }) : initial, [editor, documentRevision, initial]);
  const classNames = useMemo(() => editor ? siteClassNames(editor) : [], [editor, documentRevision]);
  const enabledLarge: readonly LargeDevice[] = project.largeBreakpoints ?? defaultLargeDevices;
  const devices = useMemo<Device[]>(() => [
    ...largeDevices.filter(id => enabledLarge.includes(id)).reverse(), 'desktop', 'tablet', 'landscape', 'mobile',
  ], [enabledLarge]);
  const device = deviceForWidth(canvasWidth, enabledLarge);
  const selectDevice = useCallback((next: Device) => setCanvasWidth(breakpoints[next].width), [setCanvasWidth]);
  function selectLarge(next: LargeDevice) {
    if (!editor) return;
    if (!enabledLarge.includes(next)) {
      updateSite(editor, site => {
        const current = addedLargeDevices(site.largeBreakpoints);
        site.largeBreakpoints = { added: largeDevices.filter(id => id === next || current.includes(id)) };
      });
      // Activate the new style scope in the same render as the new canvas width.
      setDocumentRevision(count => count + 1);
    }
    selectDevice(next);
  }
  const assets = useMemo(() => editor ? imageAssets(editor) : [], [editor, assetRevision, workspaceGeneration]);
  const sourcePage = componentWorkspace.origin.current?.page ?? editor?.Pages.getSelected();
  const page = project.pages.find(({ id }) => id === sourcePage?.getId()) ?? project.pages[0];
  const pageToDelete = dialog?.type === 'delete-page' && project.pages.find(item => item.id === dialog.pageId);
  const settingsPage = settingsPageId ? project.pages.find(item => item.id === settingsPageId) : undefined;
  useEffect(() => {
    if (settingsPageId && !settingsPage) closePageSettings();
  }, [settingsPageId, settingsPage]);
  const wrapper = editor?.Pages.get(page.id)?.getMainComponent();
  const actionRoot = scopeRoot ?? wrapper;
  const componentTree = useMemo(() => editor && scopeRoot ? readNode(editor,scopeRoot,false,true) : undefined, [editor,scopeRoot,documentRevision]);
  const nodes = useMemo(() => componentTree?.children ?? (editor && wrapper ? wrapper.components().models
    .filter((node) => !node.is('textnode')).map((node) => readNode(editor, node)) : []), [editor, wrapper, componentTree, documentRevision]);
  const coreSelection = editor?.getSelected();
  const templateSelection = coreSelection && templateComponent(coreSelection);
  const list = owningList(coreSelection);
  const recordList = list === coreSelection ? owningList(list?.parent()) : list;
  const isBody = Boolean(coreSelection?.is('wrapper'));
  const selected = editor && coreSelection ? readNode(editor, coreSelection, true, coreSelection === scopeRoot) : undefined;
  const assetTarget = selected?.kind === 'img' && !selected.bindings?.src ? templateSelection : undefined;
  const closedDefinition = editor && coreSelection !== scopeRoot ? componentDefinition(editor,coreSelection) : undefined;
  const withinInstance = !!(selected && componentLevel && !closedDefinition);
  const definition = withinInstance && componentLevel ? project.components.find(c => c.id === componentLevel.main.getId()) : undefined;
  const variantsOf = (main: CoreComponent) => [{id:'',name:'Base'}, ...componentVariants(main)];
  const variants = componentLevel ? variantsOf(componentLevel.main) : [];
  const variant = variants.find(item => item.id === componentLevel?.variant) ?? variants[0];
  const canShowNameInput = dedicated && (variantNameTarget?.surface !== 'navigator' || view === 'layers') &&
    variants.some(item => item.id === variantNameTarget?.id);
  useEffect(() => {
    if (variantNameTarget && !canShowNameInput) setVariantNameTarget(undefined);
  }, [variantNameTarget, canShowNameInput]);
  const variantNaming: VariantNaming = {
    target: variantNameTarget,
    start: (id, surface) => setVariantNameTarget({ id, surface }),
    close: () => setVariantNameTarget(current => current === variantNameTarget ? undefined : current),
    save(id, value) {
      if (!editor || !componentLevel || !dedicated) return false;
      try { renameComponentVariant(editor, componentLevel.main, id, value); return true; }
      catch (cause) { notify(errorMessage(cause, 'No se pudo cambiar el nombre de la variante.')); return false; }
    },
  };
  function createVariant(surface: VariantNameSurface) {
    if (!editor || !componentLevel || !dedicated) return;
    try {
      const created = addComponentVariant(editor, componentLevel.main);
      componentWorkspace.setVariant(created.id);
      variantNaming.start(created.id, surface);
    } catch (cause) { notify(errorMessage(cause, 'No se pudo crear la variante.')); }
  }
  useEffect(() => {
    if (!editor || !componentLevel) return;
    const definitions = editor.Components.getSymbols();
    const missing = componentWorkspace.levels.findIndex(level => !definitions.includes(level.main) ||
      (!level.canvas && wrapper && !level.root.parents().includes(wrapper)));
    if (missing >= 0) backToComponent(missing-1);
    else if (variant && componentLevel.variant !== variant.id) componentWorkspace.setVariant(variant.id);
  }, [editor, componentLevel, documentRevision, wrapper]);
  const editingVariant = !!(componentLevel && variant?.id && templateSelection && editor && variantTarget(editor,componentLevel.main,templateSelection));
  if (editingVariant && selected && editor && componentLevel && templateSelection) selected.styles = variantRules(editor,componentLevel.main,templateSelection,variant.id);
  const breadcrumb: CoreComponent[] = [];
  for (let item = selected ? coreSelection : undefined; item && item !== scopeRoot && !item.is('wrapper'); item = item.parent()) breadcrumb.unshift(item);
  const route = useMemo(() => pageRoute(project, page, entrySlug), [project, page, entrySlug]);
  const renderReference = useCallback((id: string) => editor && componentLevel ?
    componentPreviewDocument(editor,project,route,componentLevel.main,id) : '', [editor,project,route,componentLevel?.main]);
  useLayoutEffect(() => {
    if (!dedicated || !editor || !scopeRoot) return;
    return observeCanvasFrame(editor, () => {
      let clean: (() => void) | undefined;
      const apply = () => { clean?.(); clean = projectVariant(editor,scopeRoot,variant?.id ?? ''); };
      apply();
      const frame = requestAnimationFrame(apply);
      return () => { cancelAnimationFrame(frame); clean?.(); };
    });
  }, [editor,dedicated,scopeRoot,variant?.id,documentRevision]);
  const [locationReady,setLocationReady]=useState(false);
  const locationChanged = useRef(false);
  useEffect(() => {
    if (!editor || !cloudUser()) return;
    let active = true;
    locationChanged.current = false;
    const events = 'component:selected component:deselected page:select';
    const onChange = () => { locationChanged.current = true; };
    editor.on(events, onChange);
    void readPersonal<{page:string; entry?:string; element?:string; body?:boolean; mode?:string}>(siteId, 'location').catch(() => undefined).then(last => {
      if (!active) return;
      editor.off(events, onChange);
      const savedPage = last && editor.Pages.get(last.page);
      if (!locationChanged.current && savedPage) {
        editor.Pages.select(savedPage);
        setEntrySlug(last.entry);
        if (!initialMode && last.mode === 'cms') setMode('cms');
        const body = savedPage.getMainComponent();
        const element = last.element && editor.Components.getById(last.element);
        if (last.body) editor.select(body);
        else if (element && element.parents().includes(body)) editor.select(element);
      }
      setLocationReady(true);
    });
    return () => { active = false; editor.off(events, onChange); };
  }, [editor, siteId, initialMode]);
  const selectedId = isBody ? undefined : coreSelection?.getId();
  useEffect(() => {
    if (!locationReady || !cloudUser() || componentLevel) return;
    const timer = setTimeout(() => void savePersonal(siteId,'location',{
      page: page.id, entry: entrySlug, element: selectedId, body: isBody || undefined, mode,
    }).catch(() => {}), 350);
    return () => clearTimeout(timer);
  }, [siteId, page.id, entrySlug, selectedId, isBody, mode, locationReady, componentLevel]);
  const collection = page.collectionId ? project.collections.find(({ id }) => id === page.collectionId) : undefined;
  const cmsVisible = mode === 'cms' && !preview;
  const commentsVisible = view === 'comments' && !cmsVisible && !preview;
  const variablesVisible = view === 'variables' && !cmsVisible && !preview;
  const drawerView = commentsVisible && commentsDrawerClosed ? null : view;
  const drawerOpen = !!drawerView && drawerView !== 'variables' && !preview;
  const drawerDocked = drawerOpen && panelLayout.pinned;
  useCanvasShortcuts(editor, !opening && !cmsVisible && !variablesVisible && !dialog && !settingsPageId && !rolePreview, changeCanvasSettings, devices, selectDevice);
  const allInteractions = useMemo(() => editor && view === 'interactions' ? siteInteractions(editor) : [], [editor, view, documentRevision]);
  const selectElement = useCallback((node: CoreComponent) => {
    editor?.select(node);
  }, [editor]);
  const normalizeTarget = (node: CoreComponent) => editor ? componentSelectionTarget(editor,node,componentWorkspace.trail.current.at(-1)?.root) : undefined;
  useComponentSelection(editor, mode === 'design' && !preview && !commentsVisible && !variablesVisible && !rolePreview,
    componentLevel,componentWorkspace.trail,componentWorkspace.transitioning,{
      onEnter: node => enterInstance(node,false),
      onOutside: node => {
        if (!componentWorkspace.trail.current.some(level => node === level.root || node.parents().includes(level.root))) restorePageView();
        componentWorkspace.leaveFor(node);
      },
      draggedDefinition,
    });
  const elementActions = useElementActions({
    editor, enabled: mode === 'design' && !preview && !variablesVisible && !commentsVisible && !dialog && !rolePreview, pageId: page.id, onSelect: selectElement,
    scopeRoot, normalizeTarget, variantStyleName: editingVariant ? variant.name : undefined,
    onEditComponent: node => enterInstance(node,true),
    onSettings: node => {
      selectElement(node);
      setEditingMotion(null);
      setInspectorTab('settings');
    },
    onCreateComponent: node => setDialog({ type: 'component', pageId: page.id, nodeId: node.cid }),
    notify,
  });
  const componentSource = dialog?.type === 'component' && actionRoot && dialog.pageId === page.id
    ? componentById(actionRoot, dialog.nodeId) : undefined;
  const editingPageTrigger = editingMotion?.pageId === page.id && editingMotion.cid === wrapper?.cid;
  const motionOwner: CoreComponent | undefined = templateSelection ?? (editingPageTrigger ? wrapper : undefined);
  const motionTarget = coreSelection ?? motionOwner;
  const ownerCid = motionOwner?.cid;
  useEffect(() => {
    setEditingMotion(current => current && current.cid === ownerCid && current.pageId === page.id ? current : null);
  }, [ownerCid, page.id]);
  const motions = interactionsOf(motionOwner);
  const activeMotion = inspectorTab === 'interactions' && editingMotion?.cid === motionOwner?.cid && editingMotion?.pageId === page.id
    ? motions.find(item => item.id === editingMotion?.id) : undefined;
  const activeAction = activeMotion?.actions.find(action => action.id === actionId) ?? activeMotion?.actions[0];

  function showInteraction(id: string, owner = motionOwner, pageId = page.id) {
    if (!owner) return;
    setInspectorTab('interactions');
    setActionId('');
    setEditingMotion({ cid: owner.cid, pageId, id });
  }
  function chooseTrigger() {
    setInspectorTab('interactions');
    setEditingMotion(null);
    requestAnimationFrame(() => document.querySelector<HTMLButtonElement>('.motion-trigger, .inspector-trigger-heading button:enabled')?.focus());
  }
  function createInteraction(trigger: Trigger, preset?: Preset, owner = templateSelection) {
    if (!owner) return;
    const name = selected?.name ?? page.name;
    const item = makeInteraction(trigger, name, preset);
    if (preset) item.name = `${presets[preset].label} · ${name}`;
    owner.set('formaInteractions', [...interactionsOf(owner), item]);
    showInteraction(item.id, owner);
  }
  function editPageTrigger(id?: string) {
    if (!wrapper) return;
    if (id) showInteraction(id, wrapper);
    else createInteraction('load', undefined, wrapper);
  }
  function clearCanvasSelection() {
    locationChanged.current = true;
    editor?.getModel().setHovered();
    editor?.select();
    setEditingMotion(null);
  }
  function openGlobalInteraction(entry: InteractionEntry) {
    if (!editor) return;
    if (scopeRoot && !normalizeTarget(entry.owner)) leaveComponents();
    if (entry.pageId !== page.id) switchPage(entry.pageId);
    editor.select(entry.owner, { scroll: true });
    showInteraction(entry.interaction.id, entry.owner, entry.pageId);
  }
  function chooseStyle(owner: string, name?: string) {
    setStyleChoice({ owner, selector: name ? editor?.Selectors.get('.' + name) : undefined });
  }
  function locateSelector(use: SelectorUse, className?: string) {
    const body = editor?.Pages.get(use.pageId)?.getMainComponent();
    const node = body && componentById(body, use.node.cid);
    if (!editor || !node) return;
    if (use.pageId !== page.id) switchPage(use.pageId);
    if (scopeRoot && !normalizeTarget(node)) leaveComponents();
    editor.select(node, { scroll: true });
    setEditingMotion(null);
    chooseStyle(node.cid, className);
    setInspectorTab('style');
  }
  const changeInteraction: ChangeInteraction = change => {
    if (!motionOwner || !activeMotion) return;
    motionOwner.set('formaInteractions', interactionsOf(motionOwner).map(item => item.id === activeMotion.id ? change(item) : item));
  };

  function switchPage(key: string, slug?: string) {
    if (!editor) return;
    const page = editor.Pages.get(key);
    if (!page) return;
    leaveComponents();
    elementActions.close(false);
    setCommentFocus(null);
    if (view === 'variables') setView(null);
    editor.select();
    editor.Pages.select(page);
    setEntrySlug(slug);
  }
  function visitComment(pageId: string, thread: CommentThread, messageId?: string) {
    const destination = project.pages.find(item => item.id === pageId);
    if (!destination) return;
    const records = project.collections.find(item => item.id === destination.collectionId)?.entries;
    const entry = records?.find(item => item.id === thread.entryId);
    if (page.id !== pageId || (entry && entry.id !== route.entry?.id)) switchPage(pageId, entry?.slug);
    selectDevice(thread.device);
    setCommentFocus({ pageId, threadId: thread.id, messageId, scroll: true });
  }
  const commentsOnCanvas = useMemo(() => {
    if (!commentsVisible || !page.comments?.length) return noComments;
    const records = new Set(collection?.entries.map(entry => entry.id));
    return page.comments.filter(item => (showResolved || !item.resolved) && (!onlyMentions || threadMentionsUser(item,cloudUser()?.id)) &&
      (!item.entryId || item.entryId === route.entry?.id || !records.has(item.entryId)));
  }, [commentsVisible, page.comments, showResolved, onlyMentions, collection?.entries, route.entry?.id]);
  const navigate = useCallback((path: string) => {
    const target = routesFor(project).find((candidate) => candidate.path === path);
    if (!target || !editor) return;
    editor.select();
    editor.Pages.select(target.page.id);
    setEntrySlug(target.entry?.slug);
  }, [editor, project]);

  function selectNode(cid: string | null) {
    if (!editor || !actionRoot) return;
    const node = cid ? componentById(actionRoot, cid) : actionRoot;
    if (node) editor.select(node);
  }

  function restorePageView() {
    const previous = previousComponentView.current;
    if (previous) { setView(previous.view); setCanvasSize(previous.size); setExpanded(previous.expanded); }
    previousComponentView.current = undefined;
  }
  function backToComponent(index: number) {
    if (index < 0) restorePageView();
    else setView('layers');
    setEditingMotion(null);
    componentWorkspace.backTo(index);
  }
  function leaveComponents() {
    if (componentWorkspace.trail.current.length) backToComponent(-1);
  }
  function enterDefinition(main: CoreComponent, source: CoreComponent | undefined, isolated: boolean) {
    if (!editor) return;
    afterPageSettings(() => {
      if (!editor.Components.getSymbols().includes(main)) { notify('El componente ya no está en la biblioteca.'); return; }
      if (!componentWorkspace.trail.current.length) {
        previousComponentView.current = { view: selectedView, size: canvasSize, expanded };
        setComponentZoom('fit');
      }
      locationChanged.current = true;
      const current = componentWorkspace.trail.current.at(-1);
      const variant = current?.main === main ? current.variant : source ? instanceVariant(editor,source,current?.root) : '';
      componentWorkspace.open(main,source,isolated,variant);
      setExpanded(false); setPreview(false); setEditingMotion(null); setView('layers');
    });
  }
  function enterInstance(node: CoreComponent, isolated: boolean) {
    if (!editor) return;
    const current = componentWorkspace.trail.current.at(-1);
    const main = node === current?.root ? current.main : componentDefinition(editor,node);
    if (main) enterDefinition(main,node === current?.root ? current.source : node,isolated);
  }
  function focusSymbol(key: string, cid?: string) {
    const main = editor?.Components.getSymbols().find(item => item.getId() === key);
    if (!editor || !main) return;
    const node = cid && actionRoot ? componentById(actionRoot,cid) : coreSelection;
    const instance = node && componentDefinition(editor,node) === main ? node :
      componentWorkspace.current?.main === main ? componentWorkspace.current.source : undefined;
    enterDefinition(main,instance,true);
  }

  function makeComponent(name: string) {
    if (!editor || !componentSource) return;
    const created = createSharedComponent(editor,componentSource,name,scopeRoot);
    if (!created) throw new Error('Elige un elemento editable para crear el componente.');
    editor.select(created.instance);
    setView('layers');
    setDialog(null);
    notify(`«${name}» se añadió a Componentes.`);
  }

  function sharedComponent(key: string) {
    return editor?.Components.getSymbols().find((item) => item.getId() === key);
  }

  function libraryContent(item: Extract<DragItem, { type: 'layout' | 'block' | 'asset' }>) {
    if (!editor) return;
    if (item.type === 'layout') return makeCoreLayout(editor, item.layoutId);
    if (item.type === 'block') return makeCoreBlock(editor, item.block, project.collections[0]?.id);
    const asset = readImageAsset(editor.AssetManager.getAll().get(item.assetId));
    if (!asset) return;
    const block = makeCoreBlock(editor, 'image');
    return { ...block, name: asset.name, attributes: { ...block.attributes, src: asset.src } };
  }

  function openLayoutPicker(position: Position) {
    if (!editor || !actionRoot) return;
    const section = position.targetId ? componentById(actionRoot, position.targetId) : undefined;
    if (position.targetId && !section) return;
    const location = section && `${position.side === 'before' ? 'Antes' : 'Después'} de «${section.getName()}»`;
    setDialog({ type: 'layout', pageId: page.id, position, location });
  }

  function insert(item: DragItem, requested?: Position) {
    if (!editor || !actionRoot) return;
    const target = requested ? (requested.targetId ? componentById(actionRoot, requested.targetId) : actionRoot) : coreSelection;
    if (requested?.targetId && !target) { notify('Ese elemento ya no está en la página.'); return; }
    let parent = actionRoot;
    let at: number | undefined;
    if (item.type === 'layout' && !requested) {
      // A click adds a page section. An explicit drop can still target a nested container.
      let section = target;
      while (section && section !== actionRoot && !section.is('wrapper')) {
        if (section.get('tagName') === 'main') { parent = section; break; }
        const owner = section.parent();
        if (!owner) break;
        if (owner === actionRoot || owner.get('tagName') === 'main' || section.is('forma-layout')) {
          parent = owner;
          at = section.index() + 1;
          break;
        }
        section = owner;
      }
    } else if (target && target !== actionRoot && !target.is('wrapper')) {
      if (requested?.side === 'inside' || (!requested && canEditChildren(editor,target,scopeRoot) && (target.get('droppable') || target.is(listType)))) parent = collectionTarget(target);
      else {
        parent = target.parent() ?? actionRoot;
        at = parent.components().indexOf(target) + (requested?.side === 'before' ? 0 : 1);
      }
    }
    if (!requested && item.type === 'block' && item.block === 'list-item' && target?.get('tagName') === 'li') {
      parent = target.parent() ?? actionRoot;
      at = target.index() + 1;
    }
    if (!canEditChildren(editor,parent,scopeRoot)) { notify('Abre el componente para insertar elementos en su estructura.'); return; }
    const source = item.type === 'node' ? componentById(actionRoot, item.nodeId)
      : item.type === 'component' ? sharedComponent(item.componentId) : libraryContent(item);
    if (!source) return;
    if (item.type === 'component') {
      const main = source as CoreComponent;
      if (!canNestComponent(editor,parent,main)) { notify('La instancia crearía un ciclo entre componentes.'); return; }
    }
    const fits = item.type === 'node' || item.type === 'component'
      ? editor.Components.canMove(parent, source, at).result
      : definitionFits(editor, { parent, at }, source as ComponentDefinition);
    if (!fits) {
      notify(item.type === 'block' && item.block === 'list-item' ? 'Selecciona una lista para añadirle un elemento.' : 'Elige un contenedor compatible con este bloque.');
      return;
    }
    if (item.type === 'node') {
      const model = source as CoreComponent;
      model.move(parent, { at });
      editor.select(model);
    } else {
      const content = item.type === 'component' ? editor.Components.addSymbol(source as CoreComponent) : source;
      if (!content) return;
      const [added] = parent.append(content, { at });
      if (added) {
        editor.select(added);
        if (item.type === 'block' && ['code-embed', 'custom-element', 'youtube', 'google-map'].includes(item.block)) setInspectorTab('settings');
        if (item.type === 'layout' || item.type === 'asset') {
          editor.Canvas.scrollTo(added, { block: 'nearest', inline: 'nearest' });
          notify('Se añadió «' + added.getName() + '».');
        }
      }
    }
  }

  function beginDrag(item: DragItem, event: DragEvent<HTMLElement>) {
    if (!editor || !actionRoot) return;
    draggedDefinition.current = item.type === 'component' ? sharedComponent(item.componentId) : undefined;
    startDrag(event.dataTransfer, item);
    if (item.type === 'node') {
      const source = componentById(actionRoot, item.nodeId);
      if (source) editor.Canvas.startDrag({ model: source, content: { tagName: source.get('tagName'), formaMoveNode: source.cid } });
      return;
    }
    if (item.type !== 'component') {
      const content = libraryContent(item);
      if (content) editor.Canvas.startDrag({ content });
      return;
    }
    const main = sharedComponent(item.componentId);
    if (main) editor.Canvas.startDrag({
      model: main, dragDef: { tagName: main.get('tagName') },
      content: () => (editor.Components.addSymbol(main) as unknown as ComponentDefinition) ?? [],
    });
  }

  function endDrag() {
    draggedDefinition.current = undefined;
    if (!editor) return;
    editor.Canvas.endDrag();
  }

  const uploadAssets = useCallback(async (files: File[], folder?: string) => {
    if (!editor || paused.current) throw new Error('El proyecto se está abriendo.');
    const generation = uploadGeneration.current;
    const { images, errors } = await readImageFiles(files, folder);
    if (paused.current || generation !== uploadGeneration.current) throw new Error('El proyecto cambió durante la carga.');
    const site = editor.Pages.getAll()[0]?.getMainComponent().get('formaSite') as Pick<Project, 'assetFolders'> | undefined;
    if (folder && !site?.assetFolders?.some(item => item.id === folder)) images.forEach(image => { delete image.folder; });
    return { ...addImageAssets(editor, images), errors };
  }, [editor]);

  async function uploadImage(file: File) {
    const { sources, errors } = await uploadAssets([file]);
    if (!sources[0]) throw new Error(errors[0] ?? 'No se pudo cargar la imagen.');
    return sources[0];
  }

  async function uploadToElement(file: File) {
    const image = selected?.kind === 'img' ? templateSelection : undefined;
    if (!editor || !actionRoot || !image) return;
    try {
      const src = await uploadImage(file);
      if (componentById(actionRoot, image.cid)) applyImage(editor, image, src);
    } catch (error) { notify(errorMessage(error, 'No se pudo cargar la imagen.')); }
  }

  function useAsset(assetId: string) {
    if (!editor || paused.current) return;
    const asset = readImageAsset(editor.AssetManager.getAll().get(assetId));
    if (!asset) return;
    if (assetTarget) applyImage(editor, assetTarget, asset.src);
    else insert({ type: 'asset', assetId });
  }

  function addClass(name: string, remove = false) {
    if (!coreSelection || !validClass(name)) return;
    if (remove) coreSelection.removeClass(name);
    else coreSelection.addClass(name);
  }

  async function buildZip() {
    if (!editor || exporting) return;
    setExporting(true);
    try {
      const [domain, integrations] = await Promise.all([
        project.domain || publishingSite(siteId, true).then(site => site.domain || '').catch(() => ''), readExportApps(siteId),
      ]);
      const result = await exportSite(editor, { ...project, domain }, siteId, integrations.context);
      notify(`ZIP exportado con ${result.pages} páginas.${result.external ? ` ${result.external} recursos externos figuran en recursos-externos.txt.` : ''}${integrations.notice ? ' '+integrations.notice : ''}`);
    } catch (error) { notify(errorMessage(error, 'No se pudo exportar el sitio.')); }
    finally { setExporting(false); }
  }

  async function backup() {
    if (!editor || recovering) return;
    setRecovering(true);
    try { await downloadBackup(createBackup(editor), project.name, siteId); notify('Respaldo editable descargado.'); }
    catch (error) { notify(errorMessage(error, 'No se pudo generar el respaldo.')); }
    finally { setRecovering(false); }
  }

  async function readImport(file?: File) {
    if (!file) return;
    setRecovering(true);
    try { setImportCandidate(parseBackup(await file.text())); }
    catch (error) { notify(errorMessage(error, 'No se pudo abrir el respaldo.')); }
    finally { setRecovering(false); }
  }

  async function replaceWorkspace(restore: Backup) {
    if (!editor || paused.current) return;
    leaveComponents();
    paused.current = true;
    uploadGeneration.current += 1;
    setRecovering(true);
    setPreview(false);
    if (saveTimer.current) clearTimeout(saveTimer.current);
    const previous = createBackup(editor);
    try {
      const replacement = canManageSiteSettings(role) ? restore : applyBackupSettings(restore, backupSettings(previous));
      editor.UndoManager.skip(() => editor.loadProjectData(prepareProject(replacement.data)));
      await persist(createBackup(editor), previous);
      dirty.current = false;
      editor.UndoManager.clear();
      editor.clearDirtyCount();
      editor.select();
      passedStartup.current = true;
      elementActions.reset();
      setStyleChoice(undefined);
      setCommentFocus(null);
      setWorkspaceGeneration((value) => value + 1);
      setCmsGeneration(value => value + 1);
      setMode('design');
      setEntrySlug(undefined);
      setEditingMotion(null);
      setImportCandidate(undefined);
      setDocumentRevision((count) => count + 1);
      setDialog(null);
      notify('Proyecto restaurado.');
    } catch (error) {
      editor.UndoManager.skip(() => editor.loadProjectData(prepareProject(previous.data)));
      setAssetRevision((count) => count + 1);
      setDocumentRevision((count) => count + 1);
      notify(errorMessage(error, 'No se pudo restaurar el proyecto.'));
    } finally {
      paused.current = false;
      setRecovering(false);
    }
  }

  async function commitPageSettings(next: Page) {
    const current = editor?.Pages.get(next.id);
    if (!editor || !current || next.id !== settingsPageId) throw new Error('La página ya no está disponible.');
    if (!passedStartup.current || paused.current || recovering) throw new Error('Espera a que el sitio esté listo para guardar.');
    async function checkConflict() {
      if (!cloudUser()) return;
      const key = 'ui-conflict:' + siteId;
      if (await withRecords([key], 'readonly', records => Boolean(records[key])))
        throw new Error('Hay cambios en conflicto en este sitio. Resuélvelos antes de guardar los ajustes de la página.');
    }
    await checkConflict();
    const root = current.getMainComponent();
    const previous = root.get('formaPage');
    const previousName = current.getName();
    const previousBasis = editorBasis.current;
    savePage(editor, next, false, { select: false });
    const edited = root.get('formaPage');
    dirty.current = true;
    try { await flush(); await checkConflict(); }
    catch (error) {
      if (root.get('formaPage') === edited) {
        const wasPaused = paused.current;
        paused.current = true;
        try {
          editor.UndoManager.skip(() => { root.set('formaPage', previous); current.set('name', previousName); });
          editorBasis.current = previousBasis;
        } finally { paused.current = wasPaused; }
      }
      throw error;
    }
  }

  const pageActions: PagePanelActions = {
    settingsPageId,
    getFrameDocument: () => editor?.Canvas.getDocument(),
    onPage: id => afterPageSettings(() => switchPage(id)),
    onEditPage: openPageSettings,
    onDeletePage: pageId => afterPageSettings(() => setDialog({ type: 'delete-page', pageId })),
    onNewPage: (folder, sourceId) => afterPageSettings(() => setDialog({ type: 'page', folder, sourceId })),
    onNewTemplate: () => afterPageSettings(() => setDialog({ type: 'page', template: true, sourceId: isStaticPage(page) ? page.id : undefined })),
    onNewFolder: () => afterPageSettings(() => setDialog({ type: 'folder' })),
    onRemoveFolder: path => {
      if (editor) updateSite(editor, site => { site.pageFolders = site.pageFolders?.filter(folder => folder.path !== path); });
    },
    onNotFound: () => afterPageSettings(() => {
      if (!editor) return;
      const existing = editor.Pages.getAll().find(p => p.getMainComponent().get('formaPage')?.kind === 'not-found');
      if (existing) { switchPage(existing.getId()); return; }
      const key = id();
      savePage(editor, { id: key, name: '404', kind: 'not-found', path: notFoundPath, seoTitle: 'Página no encontrada', description: '', nodes: [] }, true, { select: false });
      switchPage(key);
    }),
    onCollection: collectionId => afterPageSettings(() => {
      cmsNavigation.current?.configureCollection(collectionId);
      setPreview(false); setMode('cms');
    }),
  };
  const [,redrawCloud]=useState(0);
  const [remoteChanged,setRemoteChanged]=useState(false);
  useEffect(()=>{if(!cloudUser())return;
    const refresh=()=>{if(document.visibilityState==='visible')void syncNow(siteId).catch(()=>{});};
    const status=onCloud('status',()=>redrawCloud(n=>n+1));
    const changed=onCloud('changed',(e:Event)=>{if((e as CustomEvent).detail===siteId)setRemoteChanged(true);});
    const interval=setInterval(refresh,15000);window.addEventListener('online',refresh);window.addEventListener('focus',refresh);
    return()=>{clearInterval(interval);window.removeEventListener('online',refresh);window.removeEventListener('focus',refresh);status();changed();};
  },[siteId]);
  useEffect(()=>{
    if(!editor||!remoteChanged)return;
    let active=true;
    const apply=async()=>{
      if(paused.current||dirty.current||settingsDraft.current||cmsNavigation.current?.hasDraft()||publishing.current)return;
      await writeQueue.current;
      const doc=await readCachedSite(siteId);
      if(!active||!doc||dirty.current||settingsDraft.current||paused.current)return;

      verifyBackup(doc.current);
      const priorScope = componentWorkspace.trail.current;
      const previousPage=(componentWorkspace.origin.current?.page ?? editor.Pages.getSelected())?.getId();
      const previousElement=priorScope.length ? priorScope[0].source?.getId() : editor.getSelected()?.getId();
      const scopedPath = priorScope.map(level => ({main:level.main.getId(),source:level.source?.getId(),canvas:level.canvas,variant:level.variant}));
      const surface=editor.Canvas.getWindow(),scrollY=surface?.scrollY??0;
      paused.current=true;
      try{
        if (priorScope.length) componentWorkspace.backTo(-1);
        editor.UndoManager.skip(()=>editor.loadProjectData(prepareProject(sanitizeDocument(doc.current.data))));
        const page=previousPage&&editor.Pages.get(previousPage);if(page)editor.Pages.select(page);
        if(previousElement){const element=editor.Components.getById(previousElement);if(element)editor.select(element);}
        for (const step of scopedPath) {
          const main = editor.Components.getSymbols().find(def => def.getId() === step.main);
          if (!main) break;
          const instance = step.source ? editor.Components.getById(step.source) : undefined;
          if (!step.canvas && !instance) break;
          componentWorkspace.open(main,instance,step.canvas,step.variant);
        }
        if (priorScope.length && !componentWorkspace.trail.current.length) restorePageView();
        editor.UndoManager.clear();editor.clearDirtyCount();passedStartup.current=true;
        editorBasis.current=createBackup(editor);currentRevision.current=doc.revision;setRecovery(doc.recovery);
        setWorkspaceGeneration(n=>n+1);setDocumentRevision(n=>n+1);setAssetRevision(n=>n+1);
        setSaveStatus({label:'Guardado en este navegador',error:false});setRemoteChanged(false);
        requestAnimationFrame(()=>{if(active)editor.Canvas.getWindow()?.scrollTo(0,scrollY);});
      }finally{paused.current=false;}
    };
    let timer:ReturnType<typeof setTimeout>;
    const attempt=async()=>{try{await apply();}catch(e){if(active)notify(errorMessage(e,'No se pudieron aplicar los cambios del equipo.'));}if(active)timer=setTimeout(attempt,400);};
    void attempt();
    return()=>{active=false;clearTimeout(timer);};
  },[editor,siteId,remoteChanged,saveStatus.error,saveStatus.label,notify]);
  const cloudState=cloudUser()?syncStatus(siteId):undefined;
  const saveLabel = !saveStatus.error && saveStatus.label.startsWith('Guardado') ? (cloudState?.label ?? 'Guardado') : saveStatus.label;
  const canUndo = editor?.UndoManager.hasUndo();
  const canRedo = editor?.UndoManager.hasRedo();
  const designTools = !!editor && !opening && !preview && !cmsVisible && !variablesVisible && !commentsVisible && !rolePreview;
  const undo = () => editor?.UndoManager.undo();
  const redo = () => editor?.UndoManager.redo();
  const openFind = () => afterPageSettings(() => setDialog({ type: 'quick-find' }));
  const findShortcut = useRef<(() => void) | undefined>(undefined);
  findShortcut.current = designTools && !dialog ? openFind : undefined;
  useEffect(() => {
    if (!editor) return;
    function keydown(event: KeyboardEvent) {
      const action = findShortcut.current;
      if (!action || event.defaultPrevented || event.isComposing || event.repeat || event.altKey || event.shiftKey ||
        !(event.ctrlKey || event.metaKey) || event.key.toLowerCase() !== 'k' || document.querySelector('dialog[open]')) return;
      const target = event.target as Element | null;
      if (target?.closest?.('input, textarea, select, [contenteditable]:not([contenteditable=false]), [role="menu"], [role="dialog"]')) return;
      event.preventDefault(); event.stopPropagation(); action();
    }
    window.addEventListener('keydown', keydown, true);
    const unbind = observeCanvasFrame(editor, (_frame, doc) => {
      const releaseFocusListeners = trackKeyboardFocus(doc.defaultView);
      doc.addEventListener('keydown', keydown, true);
      return () => {
        releaseFocusListeners();
        doc.removeEventListener('keydown', keydown, true);
      };
    });
    return () => { window.removeEventListener('keydown', keydown, true); unbind(); };
  }, [editor]);

  function findItems(): EditorFindItem[] {
    const items: EditorFindItem[] = project.pages.map(target => ({
      id: 'page:' + target.id, name: target.name, detail: target.path ? 'Página · ' + target.path : 'Plantilla', icon: File,
      open: () => switchPage(target.id),
    }));
    function visit(children: readonly ElementNode[]) {
      for (const node of children) {
        items.push({ id: 'element:' + node.id, name: node.name, detail: 'Elemento · ' + node.kind, icon: MousePointer2,
          open: () => { const model = actionRoot && componentById(actionRoot, node.id); if (model) editor?.select(model, { scroll: true }); } });
        visit(node.children);
      }
    }
    visit(nodes);
    items.push(...project.components.map(target => ({ id: 'component:' + target.id, name: target.name, detail: 'Componente',
      icon: ComponentIcon, open: () => focusSymbol(target.id) })));
    return items;
  }

  function showRole(next: PreviewRole) {
    if (openingRolePreview.current) return;
    afterPageSettings(() => {
      if (cmsVisible && cmsNavigation.current?.confirmLeave() === false) return;
      openingRolePreview.current = true;
      void saveEditing().then(() => setRolePreview(next))
        .catch(error => notify(errorMessage(error, 'No se pudo abrir la vista por rol.')))
        .finally(() => { openingRolePreview.current = false; });
    });
  }

  const findAction = { label: 'Búsqueda rápida', icon: Search, shortcut: editorShortcut('K'), keys: 'Meta+K Control+K',
    disabled: !designTools, opensDialog: true, run: openFind };
  const helpAction = { label: 'Ayuda y comentarios', icon: CircleHelp, opensDialog: true, run: () => setDialog({ type: 'help' }) };
  const menuGroups: MenuAction[][] = [
    [{ label: 'Copiar ID del sitio', icon: Copy, run: () => void copyText(siteId).then(
      () => notify('ID del sitio copiado.'), () => notify('No se pudo copiar el ID del sitio.')) },
    { label: 'Vista previa por rol', icon: ShieldCheck, disabled: !editor, submenu: [Object.entries(previewRoleLabels).map(([id, label]) => ({
      label, run: () => showRole(id as PreviewRole),
    }))] }],
    [findAction],
    [{ label: 'Deshacer', icon: Undo2, shortcut: editorShortcut('Z'), disabled: !designTools || !canUndo, run: undo },
      { label: 'Rehacer', icon: Redo2, shortcut: editorShortcut('Z', true), disabled: !designTools || !canRedo, run: redo }],
    [{ label: 'Exportar ZIP', icon: Download, disabled: !editor || exporting, run: () => afterPageSettings(() => void buildZip()) },
      { label: 'Vista previa de CSS', icon: Code2, disabled: !editor, run: () => afterPageSettings(() => {
        if (!editor) return;
        try { setDialog({ type: 'css-preview', css: previewSite(editor, project, route).css }); }
        catch (error) { notify(errorMessage(error, 'No se pudo generar el CSS.')); }
      }) },
      { label: 'Recuperación del proyecto', icon: HardDrive, disabled: !editor, run: () => afterPageSettings(() => setDialog({ type: 'recovery' })) }],
  ];
  return <>
    {opening && <LoadingScreen label="Cargando el proyecto" />}
    <div className={`app-shell${preview ? ' is-preview' : ''}`} hidden={!!rolePreview} inert={opening || !!rolePreview || undefined} aria-busy={opening || undefined}>
    <header className="toolbar">
      <div className="toolbar-left">
        <EditorMenu onDashboard={onDashboard} onSettings={canManageSiteSettings(role) ? onSiteSettings : undefined}
          onTheme={onTheme} groups={menuGroups} frameDocument={editor?.Canvas.getDocument()} helpActions={[
            { label: 'Atajos de teclado', icon: Keyboard, disabled: !designTools, run: () => setDialog({ type: 'shortcuts' }) },
            helpAction,
          ]} />
        <nav className="toolbar-modes" aria-label="Modo de trabajo">
          <button type="button" className={mode === 'design' && !preview ? 'active' : ''} aria-pressed={mode === 'design' && !preview}
            onClick={() => afterPageSettings(() => {
              if (cmsVisible && cmsNavigation.current?.confirmLeave() === false) return;
              setPreview(false); setMode('design'); if (view === 'variables') closeVariables(); else if (view === 'comments') selectPanel(null);
            })}><MousePointer2 size={15} /> Diseño</button>
          <button type="button" className={cmsVisible ? 'active' : ''} aria-pressed={cmsVisible}
            disabled={!editor} onClick={() => afterPageSettings(() => { leaveComponents(); setPreview(false); setMode('cms'); })}><Database size={15} /> CMS</button>
        </nav>
      </div>
      <div className="toolbar-center">
        {componentLevel ? <ComponentBreadcrumb pageName={page.name} levels={componentWorkspace.levels} onBack={backToComponent} /> : <>
        {canManageSiteSettings(role) ? <button type="button" className="project-button" onClick={onSiteSettings} {...controlTip("Ajustes del sitio")} disabled={!editor}><span>{project.name}</span></button> :
          <span className="editor-site-label" data-control-tip={project.name}>{project.name}</span>}
        {!cmsVisible && <><span className="path-slash" aria-hidden="true">/</span>
        <PageSwitcher project={project} page={page} disabled={!editor} actions={pageActions} /></>}</>}
      </div>
      <div className="toolbar-right">
        {accountMenu}
        <span className="sr-only" role="status" aria-label="Estado de guardado">{saveLabel}</span>
          {remoteChanged && !settingsPage && <button className="button secondary" onClick={()=>{if(!dirty.current)location.reload();else notify('Guarda un respaldo de los cambios locales antes de recargar.');}}>Recargar cambios del equipo</button>}
          {cloudState?.label==='Conflicto' && <><button className="button secondary" onClick={()=>afterPageSettings(()=>void syncNow(siteId,'local').then(()=>location.reload()).catch(e=>notify(e.message)))}>Conservar mis cambios</button><button className="button secondary" onClick={()=>afterPageSettings(()=>void syncNow(siteId,'remote').then(()=>location.reload()).catch(e=>notify(e.message)))}>Usar cambios del equipo</button></>}
        <span className="toolbar-divider" />
        {!cmsVisible && <button type="button" className="icon-button comment-mode-toggle" aria-label="Modo de comentarios" data-control-tip="Modo de comentarios" aria-pressed={commentsVisible}
          disabled={!editor} onClick={() => afterPageSettings(() => {
            setPreview(false); setMode('design'); selectPanel(commentsVisible ? null : 'comments');
          })}><MessageSquareText size={16} /></button>}
        <button type="button" className={`button secondary preview-button${preview ? ' active' : ''}`} disabled={!editor} onClick={() => afterPageSettings(() => {
          if (cmsVisible && cmsNavigation.current?.confirmLeave() === false) return;
          leaveComponents(); setExpanded(false); setPreview(state => !state);
        })}
          data-control-tip={preview ? 'Salir de vista previa' : 'Vista previa'} aria-label={preview ? 'Salir de vista previa' : 'Vista previa'} aria-pressed={preview}>
          {preview ? <X size={14} /> : <Play size={13} />}
        </button>
        <PublishControls canPublish={canPublish(role)} shareOnly={cmsVisible} editor={editor} siteId={siteId} siteName={project.name} beforePublish={async () => {
          if (!passedStartup.current) throw new Error('Recupera el proyecto antes de publicarlo.');
          if (cmsNavigation.current?.hasDraft()) throw new Error('Guarda los cambios del CMS antes de publicar.');
          if (settingsDraft.current) throw new Error('Guarda los ajustes de la página antes de publicar.');
          await saveEditing();
        }} onBusy={value => { publishing.current = value; }} />
      </div>
    </header>
    <div hidden={cmsVisible} className={`editor-body${drawerOpen ? (drawerDocked ? ' drawer-docked' : ' drawer-floating') : ''}${settingsPage ? ' page-settings-open' : ''}${variablesVisible ? ' variables-open' : ''}${commentsVisible ? ' comments-open' : ''}`}
      style={{
        '--left-panel-preferred-width': panelLayout.width === undefined ? undefined : panelLayout.width + 'px',
        '--right-panel-preferred-width': panelLayout.inspectorWidth === undefined ? undefined : panelLayout.inspectorWidth + 'px',
      } as CSSProperties}>
      {!preview && <LeftPanel view={drawerView} editor={editor} pinned={panelLayout.pinned}
        onTogglePin={() => changePanelLayout({ pinned: !panelLayout.pinned })}
        onResize={(width, remember) => changePanelLayout({ width }, remember)}
        onDismiss={() => {
          if (cmsVisible || rolePreview) return;
          if (commentsVisible) setCommentsDrawerClosed(true);
          else afterPageSettings(() => selectPanel(null));
        }}
        project={project} nodes={nodes} selected={templateSelection?.cid} bodySelected={isBody} pageId={page.id}
        componentEdit={componentLevel && componentTree ? { root: componentTree,
          variants: dedicated ? variants : undefined, activeVariant: variant?.id, onVariant: componentWorkspace.setVariant,
          onAddVariant: () => createVariant('navigator'), naming: variantNaming,
          onDeleteVariant: variantId => setDialog({type:'delete-variant',variantId}) } : undefined}
        onEnterComponent={cid => { const node = actionRoot && componentById(actionRoot,cid); if (node) enterInstance(node,false); }}
        assets={(onClose, pin) => <AssetsPanel key={workspaceGeneration} editor={editor} assets={assets} folders={project.assetFolders ?? []} pin={pin}
          targetName={assetTarget?.getName()} onClose={onClose} onUpload={uploadAssets} onUse={useAsset} onDrag={beginDrag}
          onDragEnd={endDrag} acceptDrop={!cmsVisible && !dialog && !recovering} />}
        comments={(onClose, pin) => <CommentsPanel project={project} focus={commentFocus} onVisit={visitComment} pin={pin} onClose={onClose}
          onlyMentions={onlyMentions} onMentions={()=>{setOnlyMentions(value=>!value); setCommentFocus(null);}}
          showResolved={showResolved} onShowResolved={() => { setShowResolved(current => !current); setCommentFocus(null); }} />}
        selectors={<StyleSelectorsPanel key={workspaceGeneration} editor={editor} revision={documentRevision} onLocate={locateSelector} />}
        interactions={<InteractionLibrary entries={allInteractions} elementName={closedDefinition ? undefined : selected?.name}
          elementTag={templateSelection?.get('tagName')}
          activeKey={activeMotion && motionOwner ? motionOwner.cid + '/' + activeMotion.id : undefined} onOpen={openGlobalInteraction} onPreset={preset => createInteraction(presets[preset].trigger, preset)} />}
        onNewInteraction={chooseTrigger}
        onElementMenu={(key, point, focus) => {
          const node = key && actionRoot ? componentById(actionRoot, key) : actionRoot;
          if (node) elementActions.open(node, point, focus);
        }}
        onElementKey={(event, key) => {
          const node = key && actionRoot ? componentById(actionRoot, key) : actionRoot;
          if (node) elementActions.keydown(event, node);
        }}
        onSelect={selectNode} onView={next => afterPageSettings(() => selectPanel(next))} onInsert={insert} onDrag={beginDrag} onDragEnd={endDrag}
        pageActions={pageActions}
        onEditComponent={focusSymbol}
        utilities={[{ label: 'Configuración del proyecto', icon: Settings, run: onSiteSettings }, findAction, helpAction]} />}
      {settingsPage && <PageSettingsPanel key={settingsPage.id} ref={settingsPanel} project={project} page={settingsPage}
        onSave={commitPageSettings} onClose={closePageSettings} onDirtyChange={dirty => { settingsDraft.current = dirty; }} />}
      {variablesVisible && editor && <VariablesWorkspace key={workspaceGeneration} collections={collectionsOf(project)} collectionId={variableCollection} onCollection={setVariableCollection}
        onChange={change => editVariableCollections(editor, change)} onClose={closeVariables} />}
      <main hidden={variablesVisible} className={'work-area' + (canvasSettings.toolbar === 'bottom' ? ' canvas-toolbar-bottom' : '')} aria-label="Espacio de trabajo">
        <div className="canvas-bar" ref={canvasBar}>
          {!preview && <div className="history-buttons">
            <button className="icon-button" type="button" aria-label="Deshacer" data-control-tip="Deshacer" onClick={undo} disabled={!canUndo}><Undo2 size={15} /></button>
            <button className="icon-button" type="button" aria-label="Rehacer" data-control-tip="Rehacer" onClick={redo} disabled={!canRedo}><Redo2 size={15} /></button>
          </div>}
          {dedicated && variant ? <VariantName className="component-active-variant" surface="toolbar" variant={variant} naming={variantNaming} /> : <nav className="breadcrumbs" aria-label="Ruta del elemento">
            {preview ? <span>{route.path}</span> : <>
              <button type="button" {...controlTip(scopeRoot ? 'Seleccionar componente' : 'Seleccionar cuerpo de página')} aria-current={isBody || coreSelection === scopeRoot && !!scopeRoot ? 'true' : undefined} onClick={() => selectNode(null)}>
                {componentLevel ? <><ComponentIcon size={13} className="component-color" />{componentLevel.main.getName()}</> : <><AppWindow size={13} /> Cuerpo</>}
              </button>
              {breadcrumb.map((item) => <span key={item.cid}><ChevronRight size={11} />
                <button type="button" data-control-tip={item.getName()} onClick={() => selectNode(item.cid)} aria-current={item === coreSelection ? 'true' : undefined}>{item.getName()}</button></span>)}
            </>}
          </nav>}
          <CanvasToolbar device={device} devices={devices} width={canvasWidth} scalePercent={scalePercent} settings={visibleCanvasSettings}
            componentCanvas={dedicated ? {editor,orientation:canvasSettings.componentOrientation,
              onOrientation:componentOrientation => changeCanvasSettings({componentOrientation}),onReset:()=>setResetViewKey(key=>key+1)} : undefined}
            onChange={changeVisibleCanvasSettings} onWidth={setCanvasWidth} onDevice={selectDevice} onLarge={selectLarge} expanded={expanded}
            onExpand={() => afterPageSettings(() => {
              if (commentsVisible) selectPanel(null);
              setPreview(false); setExpanded(value => !value);
            })} error={canvasSettingsError} />
        </div>
        {collection && collection.entries.length > 0 && <label className="sample-picker">
          <span>Registro de muestra</span><select aria-label="Registro de muestra" value={route.entry?.slug ?? ''} onChange={(event) => { setCommentFocus(null); setEntrySlug(event.target.value); }}>
            {collection.entries.map((entry) => <option key={entry.id} value={entry.slug}>{entry.values[collection.fields.find(({ type }) => type === 'text')?.key ?? ''] || entry.slug}</option>)}
          </select>
        </label>}
        <Canvas siteId={siteId} editor={editor} mount={setMount} project={project} route={route} device={device} size={canvasSize} settings={visibleCanvasSettings} mapsConfigured={mapsConfigured}
          componentCanvas={dedicated && componentLevel ? {name:componentLevel.main.getName(),variants,active:variant?.id ?? '',
            onActivate:componentWorkspace.setVariant,onAdd:()=>createVariant('canvas'),naming:variantNaming,orientation:canvasSettings.componentOrientation,
            renderReference,root:componentLevel.root,resetViewKey} : undefined}
          onSizeChange={setCanvasSize} rulerHost={canvasBar} onScaleChange={setScalePercent}
          expanded={expanded} devices={devices} onSelectDevice={selectDevice} onDeselect={clearCanvasSelection}
          preview={preview} visible={!cmsVisible && !variablesVisible && !rolePreview} drawerOpen={drawerDocked}
          comments={commentsVisible && editor ? {
            threads: commentsOnCanvas, focus: commentFocus,
            onSelect: item => {
              if (!panelLayout.pinned) setCommentsDrawerClosed(true);
              setCommentFocus(item ? { pageId: page.id, threadId: item.id, scroll: false } : null);
            },
            onPost: (draft, value) => {
              const item = postComment(editor, page.id, draft, value, device, route.entry?.id);
              if (item) {
                if (!threadMentionsUser(item,cloudUser()?.id)) setOnlyMentions(false);
                setCommentFocus({ pageId: page.id, threadId: item.id, scroll: false });
              }
            },
            onReply: (item, value) => replyToComment(editor, page.id, item.id, value),
            onResolve: item => { resolveComment(editor, page.id, item.id); setCommentFocus(null); },
            onExit: () => selectPanel(null),
          } : undefined}
          empty={!nodes.length} onAdd={() => setView('blocks')} onAddLayout={openLayoutPicker} onNavigate={navigate}
          onElementMenu={elementActions.open} onElementKey={elementActions.keydown} />
        {componentLevel && !dedicated && <div className="component-context-bar">
          <ComponentIcon size={15} className="component-color" /><span>Editando {componentLevel.main.getName()} en contexto</span>
          <button className="button secondary" type="button" onClick={() => enterDefinition(componentLevel.main,componentLevel.source,true)}>
            <ExternalLink size={13} />Abrir lienzo del componente</button>
          <button className="button secondary" type="button" onClick={() => backToComponent(componentWorkspace.levels.length-2)}>Listo</button>
        </div>}
        {editor && activeMotion && motionTarget && !cmsVisible && !commentsVisible && !preview &&
          <MotionTimeline key={motionTarget.cid + '/' + activeMotion.id} editor={editor} owner={motionTarget} item={activeMotion} selectedAction={activeAction?.id}
            onSelect={setActionId} onChange={changeInteraction} onClose={() => setEditingMotion(null)} />}
      </main>
      {!preview && <Inspector onResize={(width, remember) => changePanelLayout({ inspectorWidth: width }, remember)}
        modeTokens={String(templateSelection?.getAttributes()[modeAttribute] ?? '')}
        componentRootId={scopeRoot?.cid} componentCanvas={dedicated} exposedFieldKey={coreSelection?.get('formaKey')} variantStyleName={editingVariant ? variant.name : undefined}
        componentVariants={closedDefinition ? variantsOf(closedDefinition) : undefined}
        instanceVariant={closedDefinition && editor && coreSelection ? instanceVariant(editor,coreSelection,scopeRoot) : undefined}
        onInstanceVariant={closedDefinition && editor && coreSelection ? id => setInstanceVariant(editor,coreSelection,id,scopeRoot) : undefined}
        onMode={(collection, mode) => { if (templateSelection) applyVariableMode(templateSelection, collection, mode); }} onOpenVariables={openVariables} node={selected} project={project} page={page} device={device} element={coreSelection?.getEl()} definition={definition} insideInstance={withinInstance}
        assets={assets} onLibrary={() => setView('assets')} onUploadImage={uploadToElement} registerImage={uploadImage}
        styleChoice={styleChoice && styleChoice.owner === selected?.id ? styleChoice.selector?.getName() ?? '' : componentLevel ? '' : null}
        onChooseStyle={name => { if (selected) chooseStyle(selected.id, name); }}
        tab={inspectorTab} editingInteractionId={activeMotion?.id} onTab={tab => { setInspectorTab(tab); if (tab !== 'interactions') setEditingMotion(null); }}
        interactions={activeMotion ? <InteractionDetails key={motionOwner!.cid + '/' + activeMotion.id} item={activeMotion} pageName={page.name} devices={devices} action={activeAction}
          onAction={setActionId} onChange={changeInteraction} onBack={() => setEditingMotion(null)}
          onDelete={() => { motionOwner?.set('formaInteractions', interactionsOf(motionOwner).filter(item => item.id !== activeMotion.id)); setEditingMotion(null); }} /> :
          selected ? <ElementInteractions items={motions} elementName={selected.name} onCreate={createInteraction} onOpen={id => showInteraction(id)} /> :
          <UnselectedInteractions pageTriggers={scopeRoot ? [] : interactionsOf(wrapper).filter(item => item.trigger === 'load')}
            onAdd={scopeRoot || !wrapper ? undefined : () => editPageTrigger()} onOpen={editPageTrigger} />}
        listCollectionId={recordList?.getAttributes()['data-forma-collection']} nestedList={Boolean(owningList(list?.parent()))}
        onEditItem={() => { if (list) editor?.select(collectionTarget(list)); }}
        onAddWidgetItem={() => {
          if (editor && coreSelection) {
            const added = appendWidgetItem(coreSelection);
            if (added) editor.select(added);
          }
        }}
        onNode={change => {
          if (editor && coreSelection) changeNode(editor, coreSelection, readNode(editor, coreSelection, true, coreSelection === scopeRoot), change);
        }}
        classNames={classNames} onClass={addClass} onStylePreview={scope => editor && coreSelection && !closedDefinition
          ? startStylePreview(editor, coreSelection, scope, device, editingVariant && componentLevel ? {main: componentLevel.main, id: variant.id} : undefined)
          : undefined} readRules={scope => {
          if (!editor || !coreSelection) return;
          if (scope) return readStyleRules(editor, '.' + CSS.escape(scope));
          if (editingVariant && componentLevel) return variantRules(editor, componentLevel.main, coreSelection, variant.id);
          return readStyleRules(editor, elementSelector(coreSelection));
        }} onRules={(scope, changes, captureUndo) => {
          if (!editor || !coreSelection || closedDefinition) return;
          writeStyleRules(editor, () => {
            if (editingVariant && componentLevel) updateVariantStyles(editor,componentLevel.main,coreSelection,variant.id,device,changes);
            else updateStyles(editor,coreSelection,scope,device,changes);
          }, captureUndo);
        }}
        onDuplicate={() => { if (editor && coreSelection) duplicateElement(editor, coreSelection,scopeRoot); }}
        onDelete={() => { if (editor && templateSelection) removeElement(editor, templateSelection,scopeRoot); }}
        onMakeComponent={() => { if (templateSelection) setDialog({ type: 'component', pageId: page.id, nodeId: templateSelection.cid }); }} onEditComponent={focusSymbol}
        onExpose={(prop: ContentProp, exposed) => { if (componentLevel && coreSelection && !closedDefinition) exposeField(componentLevel.main, coreSelection, prop, exposed); }}
        onPageSettings={() => openPageSettings(page.id)} onNotify={notify} />}
    </div>
    {editor && <CmsWorkspace key={cmsGeneration} ref={cmsNavigation} visible={cmsVisible && !rolePreview} siteId={siteId} canPublish={canPublish(role)}
      canGenerateAi={!rolePreview && canUseAi(role)}
      beforeCmsAction={saveEditing} project={project} assets={assets}
      onSaveCollection={(definition, template) => {
        if (template) savePage(editor, template, false, { select: false, fields: definition.fields });
        updateSite(editor, (site) => {
          const existing = site.collections.find((item) => item.id === definition.id);
          if (existing) Object.assign(existing, definition);
          else site.collections.push({ ...definition, entries: [] });
        });
      }}
      onEntries={async (collectionId, change) => {
        updateSite(editor, site => {
          const item = site.collections.find(candidate => candidate.id === collectionId);
          if (!item) throw new Error('La colección ya no está disponible.');
          change(item.entries);
        });
        await saveEditing();
      }}
      onDesignPage={(pageId, slug) => { switchPage(pageId, slug); setPreview(false); setMode('design'); }} />}
    {editor && !opening && !rolePreview && !preview && <FormaAssistant scope="sites" scopeId={siteId} role={role}
      context={cmsVisible ? { surface: 'cms' } : settingsPage ? { surface: 'page-settings' } : commentsVisible ? { surface: 'review' } :
        { surface: 'design', element: assistantElement(selected), tab: inspectorTab }}
      design={designTools && !settingsPage && !scopeRoot ? { editor, pageId: page.id, device,
        async beforeApply() {
          await saveEditing();
          const revision = currentRevision.current;
          const [access] = await Promise.all([api<{ allowed: boolean }>('/sites/' + encodeURIComponent(siteId) + '/ai/design'), syncNow(siteId)]);
          if (access.allowed !== true) throw new Error('El sitio ya no está disponible para editar.');
          if ((await readCachedSite(siteId))?.revision !== revision || paused.current || publishing.current) throw staleDesign();
        },
        async afterApply() { dirty.current = true; await flush(); },
        onInteractionChange(element) {
          editor.select(element);
          setInspectorTab('interactions');
          setEditingMotion(null);
        },
      } : undefined} />}
    {elementActions.overlay}
    {dialog?.type === 'quick-find' && <EditorFindDialog items={findItems()} onClose={() => setDialog(null)} />}
    {dialog?.type === 'css-preview' && <CssPreviewDialog css={dialog.css} onClose={() => setDialog(null)} />}
    {dialog?.type === 'shortcuts' && <EditorShortcutsDialog component={dedicated} onClose={() => setDialog(null)} />}
    {dialog?.type === 'help' && <EditorHelpDialog siteId={siteId} onClose={() => setDialog(null)} />}
    {editor && pageToDelete && <DeletePageDialog key={pageToDelete.id} project={project} page={pageToDelete}
      onClose={() => setDialog(null)} onDelete={replacementId => {
        const active = editor.Pages.getSelected()?.getId() === pageToDelete.id;
        removePage(editor, pageToDelete.id, replacementId);
        if (active) setEntrySlug(undefined);
        setDialog(null);
        notify(`Se eliminó «${pageToDelete.name}».`);
        requestAnimationFrame(() => document.querySelector<HTMLElement>('.pages-search input')?.focus({ preventScroll: true }));
      }} />}
    {toast && <div className="toast" role="status"><Code2 size={17} /><span>{toast}</span><button type="button" className="icon-button" aria-label="Cerrar aviso" onClick={() => setToast('')}><X size={16} /></button></div>}
    {editor && dialog?.type === 'folder' && <FolderDialog project={project} onClose={() => setDialog(null)} onSave={folder => {
      updateSite(editor, site => { (site.pageFolders ??= []).push(folder); });
      setDialog(null);
    }} />}
    {editor && dialog?.type === 'page' && <PageDialog project={project}
      folder={dialog.folder} sourceId={dialog.sourceId} template={dialog.template}
      onClose={() => setDialog(null)} onSave={(next, shared, sourceId) => {
        if (sourceId) {
          const source = editor.Pages.get(sourceId)?.getMainComponent();
          if (!source) throw new Error('El diseño de origen ya no está disponible.');
          copyPageDesign(editor, source, next);
        } else savePage(editor, next, shared, { select: false });
        switchPage(next.id);
        setDialog(null);
      }} />}
    {componentSource && <NameDialog title="Crear componente compartido" label="Nombre del componente" initial={elementName(componentSource)}
      action="Crear componente" onSave={makeComponent} onClose={() => setDialog(null)} />}
    {dialog?.type === 'delete-variant' && dedicated && componentLevel && editor && <Modal title="Eliminar variante" onClose={() => setDialog(null)}>
      <div className="modal-body"><p>Las instancias que usan «{variants.find(v => v.id === dialog.variantId)?.name}» pasarán a Base.</p></div>
      <div className="modal-actions"><button type="button" className="button secondary" onClick={() => setDialog(null)}>Cancelar</button>
        <button type="button" className="button danger" onClick={() => {
          try {
            removeComponentVariant(editor,componentLevel.main,dialog.variantId);
            if (componentLevel.variant === dialog.variantId) componentWorkspace.setVariant('');
          } catch (error) { notify(errorMessage(error,'No se pudo eliminar la variante.')); }
          setDialog(null);
        }}>Eliminar variante</button></div>
    </Modal>}
    {dialog?.type === 'layout' && <LayoutPicker location={dialog.location} onClose={() => setDialog(null)} onPick={(layoutId) => {
      setDialog(null);
      if (page.id !== dialog.pageId) { notify('La página cambió. Elige de nuevo dónde insertar el layout.'); return; }
      insert({ type: 'layout', layoutId }, dialog.position);
    }} />}
    {dialog?.type === 'recovery' && <Modal title="Recuperación del proyecto" className="recovery-modal" onClose={() => { if (!recovering) { setImportCandidate(undefined); setDialog(null); } }}>
      <div className="modal-body recovery-body">
        <div className="recovery-actions" role="group" aria-label="Acciones de respaldo">
          <button type="button" className="button secondary" aria-label="Descargar respaldo editable" data-control-tip="Descargar respaldo editable"
            disabled={recovering} onClick={() => void backup()}>
            <Download size={16} aria-hidden="true" /><span>Descargar<span className="recovery-detail"> respaldo</span></span>
          </button>
          <button type="button" className="button secondary" aria-label="Abrir respaldo" data-control-tip="Abrir respaldo"
            disabled={recovering} onClick={() => fileInput.current?.click()}>
            <span>Abrir<span className="recovery-detail"> respaldo</span></span>
          </button>
          {recovery && <button type="button" className="button secondary" aria-label="Recuperar proyecto anterior" data-control-tip="Recuperar proyecto anterior"
            disabled={recovering} onClick={() => setImportCandidate(recovery)}>
            <span>Recuperar<span className="recovery-detail"> proyecto anterior</span></span>
          </button>}
        </div>
        <input hidden ref={fileInput} type="file" accept=".json,application/json" onChange={(event) => { void readImport(event.currentTarget.files?.[0]); event.currentTarget.value = ''; }} />
        {importCandidate && <div className="restore-confirm">
          <p>Al abrir el respaldo, tu proyecto actual quedará disponible en «Recuperar proyecto anterior».</p>
          <button type="button" className="button primary" disabled={recovering} onClick={() => void replaceWorkspace(importCandidate)}>Restaurar proyecto</button>
        </div>}
        <a href="/THIRD_PARTY_NOTICES.txt" target="_blank" rel="noreferrer">Licencias y avisos de terceros</a>
      </div>
    </Modal>}
  </div>
  {rolePreview && <RestrictedEditor key={rolePreview} siteId={siteId} siteName={siteName} mode={siteEditorMode(rolePreview)} role={rolePreview}
    navRef={null} accountMenu={accountMenu} onDashboard={onDashboard} onTheme={onTheme}
    rolePreview={{ label: previewRoleLabels[rolePreview], onExit: () => setRolePreview(undefined) }} />}
  </>;
}
