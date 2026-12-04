import React, { useCallback, useEffect, useState } from 'react';
import {
  Coins,
  Film,
  HardDrive,
  LayoutDashboard,
  Menu,
  PanelLeftClose,
  PanelLeftOpen,
  Scissors,
  Settings,
  Upload,
  X,
  ChevronRight
} from 'lucide-react';
import { CreditsModal } from './components/CreditsModal';
import { Header } from './components/Header';
import { NewProjectModal } from './components/NewProjectModal';
import { DashboardView } from './features/dashboard/DashboardView';
import { ClipEditorView } from './features/editor/ClipEditorView';
import { HomeView } from './features/home/HomeView';
import { ProjectsView } from './features/projects/ProjectsView';
import { ProjectWorkspace } from './features/projects/ProjectWorkspace';
import { SettingsView } from './features/settings/SettingsView';
import { api } from './lib/api';
import type { AppSettings, EnrichedProject } from './types/studio';

type RouteState =
  | { view: 'home' }
  | { view: 'dashboard' }
  | { view: 'projects' }
  | { view: 'project'; projectId: string }
  | { view: 'editor'; clipId: string; projectId?: string }
  | { view: 'settings' };

function parsePathToRoute(pathname: string): RouteState {
  const clean = pathname.replace(/\/+$/, '') || '/';
  if (clean === '/dashboard') {
    return { view: 'dashboard' };
  }
  if (clean === '/projects') {
    return { view: 'projects' };
  }
  if (clean === '/settings') {
    return { view: 'settings' };
  }
  const projectMatch = clean.match(/^\/projects\/([^/]+)$/);
  if (projectMatch) {
    return { view: 'project', projectId: decodeURIComponent(projectMatch[1]) };
  }
  const editorMatch = clean.match(/^\/clips\/([^/]+)$/);
  if (editorMatch) {
    return { view: 'editor', clipId: decodeURIComponent(editorMatch[1]) };
  }
  return { view: 'home' };
}

function routeToPath(route: RouteState): string {
  switch (route.view) {
    case 'home':
      return '/';
    case 'dashboard':
      return '/dashboard';
    case 'projects':
      return '/projects';
    case 'project':
      return `/projects/${encodeURIComponent(route.projectId)}`;
    case 'editor':
      return `/clips/${encodeURIComponent(route.clipId)}`;
    case 'settings':
      return '/settings';
  }
}

const FALLBACK_SETTINGS: AppSettings = {
  defaultLanguage: 'pt-BR',
  defaultAspectRatio: '9:16',
  defaultFramingMode: 'smart_layout',
  defaultSubtitleStyle: {
    enabled: true,
    presetId: 'viral-bold',
    fontFamily: 'DejaVu Sans',
    fontSize: 56,
    primaryColor: '#FFFFFF',
    highlightColor: '#FACC15',
    outlineColor: '#000000',
    backgroundBox: false,
    backgroundColor: '#000000',
    position: 'bottom',
    wordHighlight: true,
    uppercase: true,
  },
  storageDriver: 'local',
  storagePath: './storage',
};

export default function App() {
  const [route, setRoute] = useState<RouteState>(() =>
    parsePathToRoute(window.location.pathname)
  );
  const [projects, setProjects] = useState<EnrichedProject[]>([]);
  const [settings, setSettings] = useState<AppSettings>(FALLBACK_SETTINGS);
  const [loadingProjects, setLoadingProjects] = useState(true);
  const [newProjectOpen, setNewProjectOpen] = useState(false);
  const [creditsModalOpen, setCreditsModalOpen] = useState(false);
  const [credits, setCredits] = useState<number>(() => {
    try {
      const saved = Number(window.localStorage.getItem('studio_credits_balance'));
      return Number.isFinite(saved) && saved >= 0 ? saved : 120;
    } catch {
      return 120;
    }
  });
  const [mobileMenuOpen, setMobileMenuOpen] = useState(false);
  const [sidebarCollapsed, setSidebarCollapsed] = useState<boolean>(() => {
    try {
      return window.localStorage.getItem('studio_sidebar_collapsed') === 'true';
    } catch {
      return false;
    }
  });

  const toggleSidebar = useCallback(() => {
    setSidebarCollapsed((prev) => {
      const next = !prev;
      try {
        window.localStorage.setItem('studio_sidebar_collapsed', String(next));
      } catch {
        // Ignore storage errors
      }
      return next;
    });
  }, []);

  const navigate = useCallback((next: RouteState) => {
    const nextPath = routeToPath(next);
    if (window.location.pathname !== nextPath) {
      window.history.pushState(null, '', nextPath);
    }
    setRoute(next);
  }, []);

  useEffect(() => {
    const onPopState = () => {
      setRoute(parsePathToRoute(window.location.pathname));
    };
    window.addEventListener('popstate', onPopState);
    return () => window.removeEventListener('popstate', onPopState);
  }, []);

  const [sseConnected, setSseConnected] = useState(false);

  const loadProjects = useCallback(async (force = false) => {
    try {
      const data = await api.projects.list(force);
      setProjects(data.projects);
    } catch {
      // Preserve current project list cleanly on transient 429 / network drops
    } finally {
      setLoadingProjects(false);
    }
  }, []);

  useEffect(() => {
    void loadProjects();
    void api.settings
      .get()
      .then((res) => setSettings(res.settings))
      .catch(() => undefined);
  }, [loadProjects]);

  const hasRunningJobs = projects.some(
    (p) =>
      p.latestJob &&
      !['completed', 'failed', 'cancelled'].includes(p.latestJob.status)
  );

  // Keep /projects and /dashboard live across background jobs via SSE ONLY while jobs are running
  useEffect(() => {
    if (!hasRunningJobs) {
      setSseConnected(false);
      return;
    }

    let disposed = false;
    let retryTimer: number | null = null;
    let unsubscribe: (() => void) | null = null;
    let errorStreak = 0;

    const connect = () => {
      if (disposed) return;
      unsubscribe?.();
      unsubscribe = api.jobs.subscribeAll(
        (activeJobs) => {
          if (disposed) return;
          errorStreak = 0;
          setSseConnected(true);
          if (activeJobs.length === 0) return;
          const byProject = new Map(activeJobs.map((j) => [j.projectId, j]));
          setProjects((prev) =>
            prev.map((p) => {
              const liveJob = byProject.get(p.id);
              return liveJob ? { ...p, latestJob: liveJob } : p;
            })
          );
        },
        (updatedJob) => {
          if (disposed) return;
          errorStreak = 0;
          setSseConnected(true);
          setProjects((prev) =>
            prev.map((p) =>
              p.id === updatedJob.projectId ? { ...p, latestJob: updatedJob } : p
            )
          );
          if (['completed', 'failed', 'cancelled'].includes(updatedJob.status)) {
            void loadProjects(true);
          }
        },
        () => {
          if (disposed) return;
          setSseConnected(false);
          errorStreak = Math.min(4, errorStreak + 1);
          const delayMs = Math.min(30000, 5000 * Math.pow(2, errorStreak - 1));
          retryTimer = window.setTimeout(() => {
            if (!disposed) {
              void loadProjects(true);
              connect();
            }
          }, delayMs);
        }
      );
    };

    connect();
    return () => {
      disposed = true;
      setSseConnected(false);
      if (retryTimer !== null) window.clearTimeout(retryTimer);
      unsubscribe?.();
    };
  }, [hasRunningJobs, loadProjects]);

  // Safety-net periodic sync ONLY when a job is actively running AND SSE is disconnected
  useEffect(() => {
    if (!hasRunningJobs || sseConnected) return;
    const timer = window.setInterval(() => {
      void loadProjects(true);
    }, 15000);
    return () => window.clearInterval(timer);
  }, [hasRunningJobs, sseConnected, loadProjects]);

  const handleCancelProjectJob = useCallback(
    async (jobId: string) => {
      const { job } = await api.jobs.cancel(jobId);
      setProjects((prev) =>
        prev.map((p) =>
          p.id === job.projectId ? { ...p, latestJob: job } : p
        )
      );
    },
    []
  );

  const handleDeleteProject = async (projectId: string) => {
    await api.projects.delete(projectId);
    setProjects((prev) => prev.filter((p) => p.id !== projectId));
    if (route.view === 'project' && route.projectId === projectId) {
      navigate({ view: 'projects' });
    }
  };

  const handleQuickImportFile = async (
    file: File,
    onProgress: (pct: number) => void
  ) => {
    const cleanName = file.name.replace(/\.[^/.]+$/, '').slice(0, 80) || 'Novo Vídeo';
    const { project } = await api.projects.create({
      name: cleanName,
      language: settings.defaultLanguage,
    });
    try {
      await api.projects.uploadVideo(project.id, file, onProgress);
      await loadProjects();
      navigate({ view: 'project', projectId: project.id });
    } catch (err) {
      await api.projects.delete(project.id).catch(() => undefined);
      throw err;
    }
  };

  const parseProjectTitleFromUrl = (url: string): string => {
    let projectTitle = 'Vídeo via Link';
    try {
      const parsed = new URL(url);
      const lastPart = parsed.pathname.split('/').filter(Boolean).pop();
      if (lastPart) {
        projectTitle = lastPart.replace(/\.[^/.]+$/, '').slice(0, 80) || parsed.hostname;
      } else {
        projectTitle = parsed.hostname;
      }
    } catch {
      // Keep fallback title
    }
    return projectTitle;
  };

  const handleQuickImportUrl = async (url: string) => {
    const projectTitle = parseProjectTitleFromUrl(url);
    const { project } = await api.projects.create({
      name: projectTitle,
      language: settings.defaultLanguage,
    });
    try {
      await api.projects.importUrl(project.id, url);
      await loadProjects();
      navigate({ view: 'project', projectId: project.id });
    } catch (err) {
      await api.projects.delete(project.id).catch(() => undefined);
      throw err;
    }
  };

  const handleQuickManualFile = async (
    file: File,
    onProgress: (pct: number) => void
  ) => {
    const cleanName = file.name.replace(/\.[^/.]+$/, '').slice(0, 80) || 'Edição manual';
    const { project } = await api.projects.create({
      name: cleanName,
      language: settings.defaultLanguage,
    });
    try {
      await api.projects.uploadVideo(project.id, file, onProgress);
      const { clip } = await api.projects.createManualClip(project.id, {
        aspectRatio: settings.defaultAspectRatio,
        framingMode: 'center',
        title: cleanName,
      });
      await loadProjects();
      navigate({ view: 'editor', clipId: clip.id, projectId: project.id });
    } catch (err) {
      await api.projects.delete(project.id).catch(() => undefined);
      throw err;
    }
  };

  const handleQuickManualUrl = async (url: string) => {
    const projectTitle = parseProjectTitleFromUrl(url);
    const { project } = await api.projects.create({
      name: projectTitle,
      language: settings.defaultLanguage,
    });
    try {
      await api.projects.importUrl(project.id, url);
      const { clip } = await api.projects.createManualClip(project.id, {
        aspectRatio: settings.defaultAspectRatio,
        framingMode: 'center',
        title: projectTitle,
      });
      await loadProjects();
      navigate({ view: 'editor', clipId: clip.id, projectId: project.id });
    } catch (err) {
      await api.projects.delete(project.id).catch(() => undefined);
      throw err;
    }
  };

  const handleQuickCreateDemo = async () => {
    const { project } = await api.projects.create({
      name: 'Podcast Demonstração (IA)',
      language: 'pt-BR',
    });
    try {
      await api.projects.createDemoVideo(project.id);
      await loadProjects();
      navigate({ view: 'project', projectId: project.id });
    } catch (err) {
      await api.projects.delete(project.id).catch(() => undefined);
      throw err;
    }
  };

  const handleAddCredits = useCallback((amount: number) => {
    setCredits((prev) => {
      const next = prev + amount;
      try {
        window.localStorage.setItem('studio_credits_balance', String(next));
      } catch {
        // Ignore storage errors
      }
      return next;
    });
  }, []);

  const navItems = [
    {
      id: 'home',
      label: 'Enviar vídeo',
      icon: Upload,
      active: route.view === 'home',
      onClick: () => {
        navigate({ view: 'home' });
        setMobileMenuOpen(false);
      },
    },
    {
      id: 'dashboard',
      label: 'Dashboard',
      icon: LayoutDashboard,
      active: route.view === 'dashboard',
      onClick: () => {
        navigate({ view: 'dashboard' });
        setMobileMenuOpen(false);
      },
    },
    {
      id: 'projects',
      label: 'Projetos',
      icon: Film,
      active:
        route.view === 'projects' ||
        route.view === 'project' ||
        route.view === 'editor',
      onClick: () => {
        navigate({ view: 'projects' });
        setMobileMenuOpen(false);
      },
    },
    {
      id: 'settings',
      label: 'Configurações',
      icon: Settings,
      active: route.view === 'settings',
      onClick: () => {
        navigate({ view: 'settings' });
        setMobileMenuOpen(false);
      },
    },
  ];

  const handleScrollToSection = useCallback((sectionId: string) => {
    const el = document.getElementById(sectionId);
    if (el) {
      el.scrollIntoView({ behavior: 'smooth', block: 'start' });
    }
  }, []);

  const handleChangeDefaultLanguage = useCallback(async (language: string) => {
    setSettings((prev) => ({ ...prev, defaultLanguage: language }));
    try {
      const res = await api.settings.update({ defaultLanguage: language });
      setSettings(res.settings);
    } catch {
      // Keep optimistic selection if settings endpoint is temporarily unavailable
    }
  }, []);

  if (route.view === 'home') {
    return (
      <div className="min-h-screen bg-[#050507] text-zinc-100 flex flex-col">

      {/* Subtle Top Studio Announcement Strip (borderless premium dark sheen) */}
      <div className="relative z-10 overflow-hidden bg-[linear-gradient(90deg,#09090D_0%,#13151E_26%,#1A1C28_50%,#13151E_74%,#09090D_100%)] px-4 py-2.5 text-center text-[13px] font-medium tracking-[0.01em] text-zinc-200">
        <div
          aria-hidden="true"
          className="pointer-events-none absolute inset-0 bg-[radial-gradient(65%_160%_at_50%_0%,rgba(230,196,174,0.16)_0%,rgba(130,158,176,0.10)_46%,transparent_82%)]"
        />
        <button
          type="button"
          onClick={() => {
            const el = document.getElementById('localizacao');
            el?.scrollIntoView({ behavior: 'smooth', block: 'start' });
          }}
          className="group relative inline-flex items-center gap-1.5 text-zinc-200 hover:text-white transition-colors cursor-pointer"
        >
          <span>
            Voice Dubbing com autorização de voz e Tradução de Legendas em 10 idiomas disponíveis no editor
          </span>
          <ChevronRight className="h-3.5 w-3.5 text-zinc-400 transition-transform duration-200 group-hover:translate-x-0.5 group-hover:text-white" />
        </button>
      </div>
        <Header
          onGoHome={() => navigate({ view: 'home' })}
          onGoDashboard={() => navigate({ view: 'dashboard' })}
          onGoProjects={() => navigate({ view: 'projects' })}
          onGoSettings={() => navigate({ view: 'settings' })}
          onScrollToSection={handleScrollToSection}
        />

        <main className="flex-1">
          <HomeView
            projectsCount={projects.length}
            defaultLanguage={settings.defaultLanguage}
            onChangeDefaultLanguage={(lang) => void handleChangeDefaultLanguage(lang)}
            onGoHome={() => {
              window.scrollTo({ top: 0, behavior: 'smooth' });
              navigate({ view: 'home' });
            }}
            onGoToDashboard={() => navigate({ view: 'dashboard' })}
            onGoToProjects={() => navigate({ view: 'projects' })}
            onGoToSettings={() => navigate({ view: 'settings' })}
            onNewProject={() => setNewProjectOpen(true)}
            onScrollToSection={handleScrollToSection}
            onQuickImportFile={handleQuickImportFile}
            onQuickImportUrl={handleQuickImportUrl}
            onQuickCreateDemo={handleQuickCreateDemo}
            onQuickManualFile={handleQuickManualFile}
            onQuickManualUrl={handleQuickManualUrl}
          />
        </main>

        <NewProjectModal
          open={newProjectOpen}
          defaultLanguage={settings.defaultLanguage}
          onClose={() => setNewProjectOpen(false)}
          onCreated={(project) => {
            setNewProjectOpen(false);
            void loadProjects();
            navigate({ view: 'project', projectId: project.id });
          }}
        />
      </div>
    );
  }

  const isEditorView = route.view === 'editor';

  return (
    <div
      className={`flex bg-[#09090B] text-zinc-100 ${
        isEditorView ? 'h-screen overflow-hidden' : 'min-h-screen'
      }`}
    >
      {/* Desktop Sidebar */}
      <aside
        className={`hidden lg:flex lg:flex-col lg:border-r lg:border-zinc-800/80 bg-[#0D0D10] shrink-0 ${
          sidebarCollapsed ? 'lg:w-16' : 'lg:w-60'
        }`}
      >
        <div
          className={`flex h-14 items-center border-b border-zinc-800/80 ${
            sidebarCollapsed ? 'justify-center px-2' : 'justify-between px-4'
          }`}
        >
          {sidebarCollapsed ? (
            <button
              type="button"
              onClick={toggleSidebar}
              aria-label="Expandir barra lateral"
              aria-expanded={false}
              title="Expandir barra lateral"
              className="flex h-9 w-9 items-center justify-center rounded-lg text-zinc-400 hover:bg-zinc-900 hover:text-zinc-100 transition-colors cursor-pointer"
            >
              <PanelLeftOpen className="h-4 w-4" />
            </button>
          ) : (
            <>
              <button
                type="button"
                onClick={() => navigate({ view: 'home' })}
                aria-label="AI Video Clipper — Início"
                className="flex items-center gap-2.5 rounded-lg px-1 py-1 text-left hover:bg-zinc-900/50 transition-colors cursor-pointer min-w-0"
              >
                <div className="flex h-7 w-7 items-center justify-center rounded-lg bg-indigo-600 text-white shrink-0">
                  <Scissors className="h-4 w-4" />
                </div>
                <span className="font-display text-sm font-semibold tracking-tight text-zinc-100 whitespace-nowrap truncate">
                  AI Video Clipper
                </span>
              </button>

              <button
                type="button"
                onClick={toggleSidebar}
                aria-label="Recolher barra lateral"
                aria-expanded={true}
                title="Recolher barra lateral"
                className="flex h-8 w-8 items-center justify-center rounded-lg text-zinc-400 hover:bg-zinc-900 hover:text-zinc-100 transition-colors shrink-0 cursor-pointer"
              >
                <PanelLeftClose className="h-4 w-4" />
              </button>
            </>
          )}
        </div>

        <nav
          aria-label="Menu lateral"
          className={`flex-1 space-y-1 ${sidebarCollapsed ? 'p-2' : 'p-3'}`}
        >
          {navItems.map((item) => {
            const Icon = item.icon;
            return (
              <button
                key={item.id}
                type="button"
                onClick={item.onClick}
                title={sidebarCollapsed ? item.label : undefined}
                aria-label={item.label}
                className={`flex w-full items-center rounded-lg text-sm font-medium transition-colors whitespace-nowrap cursor-pointer ${
                  sidebarCollapsed
                    ? 'justify-center px-0 py-2.5'
                    : 'gap-2.5 px-3 py-2'
                } ${
                  item.active
                    ? 'bg-zinc-800/90 text-zinc-100'
                    : 'text-zinc-400 hover:bg-zinc-900 hover:text-zinc-200'
                }`}
              >
                <Icon className="h-4 w-4 shrink-0" />
                {!sidebarCollapsed && <span>{item.label}</span>}
              </button>
            );
          })}
        </nav>

        {sidebarCollapsed ? (
          <div
            title={`Armazenamento Local: ${settings.storagePath}`}
            className="flex items-center justify-center border-t border-zinc-800/80 py-3.5 text-zinc-500"
          >
            <HardDrive className="h-4 w-4" />
          </div>
        ) : (
          <div className="border-t border-zinc-800/80 p-4 text-xs text-zinc-500">
            <p className="font-medium text-zinc-400">Armazenamento Local</p>
            <p className="mt-0.5 font-mono truncate">{settings.storagePath}</p>
          </div>
        )}
      </aside>

      {/* Mobile Drawer */}
      {mobileMenuOpen && (
        <div className="fixed inset-0 z-40 flex lg:hidden">
          <div
            className="fixed inset-0 bg-black/70"
            onClick={() => setMobileMenuOpen(false)}
          />
          <aside className="relative z-50 flex w-64 flex-col border-r border-zinc-800 bg-[#0D0D10]">
            <div className="flex h-14 items-center justify-between border-b border-zinc-800 px-5">
              <button
                type="button"
                onClick={() => {
                  navigate({ view: 'home' });
                  setMobileMenuOpen(false);
                }}
                className="flex items-center gap-2 cursor-pointer"
              >
                <div className="flex h-7 w-7 items-center justify-center rounded-lg bg-indigo-600 text-white">
                  <Scissors className="h-4 w-4" />
                </div>
                <span className="font-display text-sm font-semibold text-zinc-100">
                  AI Video Clipper
                </span>
              </button>
              <button
                type="button"
                onClick={() => setMobileMenuOpen(false)}
                className="p-1 text-zinc-400 hover:text-zinc-100"
              >
                <X className="h-4 w-4" />
              </button>
            </div>
            <nav className="flex-1 space-y-1 p-3">
              {navItems.map((item) => {
                const Icon = item.icon;
                return (
                  <button
                    key={item.id}
                    type="button"
                    onClick={item.onClick}
                    className={`flex w-full items-center gap-2.5 rounded-lg px-3 py-2 text-sm font-medium transition-colors ${
                      item.active
                        ? 'bg-zinc-800 text-zinc-100'
                        : 'text-zinc-400 hover:bg-zinc-900 hover:text-zinc-200'
                    }`}
                  >
                    <Icon className="h-4 w-4" />
                    <span>{item.label}</span>
                  </button>
                );
              })}
            </nav>
          </aside>
        </div>
      )}

      {/* Main Content Area */}
      <div className="flex flex-1 flex-col min-w-0 min-h-0">
        {/* Top Contextual Header (Editor merges its controls into its own unified top bar) */}
        {!isEditorView && (
          <header className="flex h-14 items-center justify-between gap-4 bg-[#09090B] px-5 shrink-0">
            <div className="flex items-center gap-3 min-w-0">
              <button
                type="button"
                onClick={() => setMobileMenuOpen(true)}
                className="rounded-lg p-1.5 text-zinc-400 hover:bg-zinc-900 hover:text-zinc-100 lg:hidden cursor-pointer"
                aria-label="Abrir menu"
              >
                <Menu className="h-5 w-5" />
              </button>
            </div>

            <div className="flex items-center gap-2.5 shrink-0">
              <button
                type="button"
                onClick={() => setCreditsModalOpen(true)}
                title="Adicionar Créditos"
                aria-label="Adicionar Créditos"
                className="inline-flex h-8 w-8 items-center justify-center rounded-lg bg-indigo-600 text-white hover:bg-indigo-500 transition-colors shrink-0 cursor-pointer"
              >
                <Coins className="h-4 w-4" />
              </button>
            </div>
          </header>
        )}

        {/* Active View */}
        <main className={`flex-1 min-h-0 ${isEditorView ? 'overflow-hidden' : 'overflow-y-auto'}`}>
          {route.view === 'dashboard' && (
            <DashboardView
              projects={projects}
              loading={loadingProjects}
              onOpenProject={(projectId) =>
                navigate({ view: 'project', projectId })
              }
              onNewProject={() => setNewProjectOpen(true)}
              onViewAllProjects={() => navigate({ view: 'projects' })}
              onDeleteProject={handleDeleteProject}
              onQuickImportFile={handleQuickImportFile}
              onQuickImportUrl={handleQuickImportUrl}
              onQuickCreateDemo={handleQuickCreateDemo}
            />
          )}

          {route.view === 'projects' && (
            <ProjectsView
              projects={projects}
              loading={loadingProjects}
              onOpenProject={(projectId) =>
                navigate({ view: 'project', projectId })
              }
              onNewProject={() => setNewProjectOpen(true)}
              onDeleteProject={handleDeleteProject}
              onCancelJob={handleCancelProjectJob}
            />
          )}

          {route.view === 'project' && (
            <ProjectWorkspace
              projectId={route.projectId}
              settings={settings}
              onBack={() => navigate({ view: 'projects' })}
              onProcessingStarted={() => {
                void loadProjects();
                navigate({ view: 'projects' });
              }}
              onOpenEditor={(clipId) =>
                navigate({
                  view: 'editor',
                  clipId,
                  projectId: route.projectId,
                })
              }
              onProjectsChanged={loadProjects}
            />
          )}

          {route.view === 'editor' && (
            <ClipEditorView
              clipId={route.clipId}
              onBack={(projId) => {
                const targetProjectId = projId || route.projectId;
                if (targetProjectId) {
                  navigate({ view: 'project', projectId: targetProjectId });
                } else {
                  navigate({ view: 'projects' });
                }
              }}
              onClipUpdated={loadProjects}
              onOpenMobileMenu={() => setMobileMenuOpen(true)}
              onOpenCreditsModal={() => setCreditsModalOpen(true)}
            />
          )}

          {route.view === 'settings' && (
            <SettingsView
              settings={settings}
              onUpdated={(updated) => setSettings(updated)}
            />
          )}
        </main>
      </div>

      <NewProjectModal
        open={newProjectOpen}
        defaultLanguage={settings.defaultLanguage}
        onClose={() => setNewProjectOpen(false)}
        onCreated={(project) => {
          setNewProjectOpen(false);
          void loadProjects();
          navigate({ view: 'project', projectId: project.id });
        }}
      />

      <CreditsModal
        open={creditsModalOpen}
        credits={credits}
        onAddCredits={handleAddCredits}
        onClose={() => setCreditsModalOpen(false)}
      />
    </div>
  );
}
