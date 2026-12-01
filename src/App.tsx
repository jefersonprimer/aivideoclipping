import React, { useCallback, useEffect, useMemo, useState } from 'react';
import {
  Film,
  FolderKanban,
  LayoutDashboard,
  Menu,
  Plus,
  Scissors,
  Settings,
  Upload,
  X,
} from 'lucide-react';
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
  defaultFramingMode: 'center',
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
  const [mobileMenuOpen, setMobileMenuOpen] = useState(false);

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

  const loadProjects = useCallback(async () => {
    try {
      const data = await api.projects.list();
      setProjects(data.projects);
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

  const handleQuickImportUrl = async (url: string) => {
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

  const activeProjectName = useMemo(() => {
    if (route.view === 'project') {
      return (
        projects.find((p) => p.id === route.projectId)?.name || 'Projeto'
      );
    }
    if (route.view === 'editor' && route.projectId) {
      return (
        projects.find((p) => p.id === route.projectId)?.name || 'Projeto'
      );
    }
    return null;
  }, [route, projects]);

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

  return (
    <div className="flex min-h-screen bg-[#09090B] text-zinc-100">
      {/* Desktop Sidebar */}
      <aside className="hidden lg:flex lg:w-60 lg:flex-col lg:border-r lg:border-zinc-800/80 bg-[#0D0D10] shrink-0">
        <button
          type="button"
          onClick={() => navigate({ view: 'home' })}
          className="flex h-14 items-center gap-2.5 border-b border-zinc-800/80 px-5 text-left hover:bg-zinc-900/50 transition-colors cursor-pointer"
        >
          <div className="flex h-7 w-7 items-center justify-center rounded-lg bg-indigo-600 text-white shrink-0">
            <Scissors className="h-4 w-4" />
          </div>
          <span className="font-display text-sm font-semibold tracking-tight text-zinc-100 whitespace-nowrap">
            AI Video Clipper
          </span>
        </button>

        <nav className="flex-1 space-y-1 p-3">
          {navItems.map((item) => {
            const Icon = item.icon;
            return (
              <button
                key={item.id}
                type="button"
                onClick={item.onClick}
                className={`flex w-full items-center gap-2.5 rounded-lg px-3 py-2 text-sm font-medium transition-colors whitespace-nowrap cursor-pointer ${
                  item.active
                    ? 'bg-zinc-800/90 text-zinc-100'
                    : 'text-zinc-400 hover:bg-zinc-900 hover:text-zinc-200'
                }`}
              >
                <Icon className="h-4 w-4 shrink-0" />
                <span>{item.label}</span>
              </button>
            );
          })}
        </nav>

        <div className="border-t border-zinc-800/80 p-4 text-xs text-zinc-500">
          <p className="font-medium text-zinc-400">Armazenamento Local</p>
          <p className="mt-0.5 font-mono truncate">{settings.storagePath}</p>
        </div>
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
      <div className="flex flex-1 flex-col min-w-0">
        {/* Top Contextual Header */}
        <header className="flex h-14 items-center justify-between gap-4 border-b border-zinc-800/80 bg-[#09090B] px-5 shrink-0">
          <div className="flex items-center gap-3 min-w-0">
            <button
              type="button"
              onClick={() => setMobileMenuOpen(true)}
              className="rounded-lg p-1.5 text-zinc-400 hover:bg-zinc-900 hover:text-zinc-100 lg:hidden"
              aria-label="Abrir menu"
            >
              <Menu className="h-5 w-5" />
            </button>

            <nav
              aria-label="Breadcrumb"
              className="flex items-center gap-2 text-xs text-zinc-400 min-w-0"
            >
              {route.view === 'home' ? (
                <span className="font-medium text-zinc-200 whitespace-nowrap shrink-0">
                  Enviar vídeo
                </span>
              ) : route.view === 'dashboard' ? (
                <span className="font-medium text-zinc-200 whitespace-nowrap shrink-0">
                  Dashboard
                </span>
              ) : route.view === 'projects' ? (
                <span className="font-medium text-zinc-200 whitespace-nowrap shrink-0">
                  Projetos
                </span>
              ) : route.view === 'settings' ? (
                <>
                  <button
                    type="button"
                    onClick={() => navigate({ view: 'dashboard' })}
                    className="hover:text-zinc-100 transition-colors whitespace-nowrap shrink-0 cursor-pointer"
                  >
                    Dashboard
                  </button>
                  <span aria-hidden="true">/</span>
                  <span className="font-medium text-zinc-200 whitespace-nowrap shrink-0">
                    Configurações
                  </span>
                </>
              ) : (
                <>
                  <button
                    type="button"
                    onClick={() => navigate({ view: 'projects' })}
                    className="hover:text-zinc-100 transition-colors whitespace-nowrap shrink-0 cursor-pointer"
                  >
                    Projetos
                  </button>
                  {route.view === 'project' && (
                    <>
                      <span aria-hidden="true">/</span>
                      <span className="truncate font-medium text-zinc-200">
                        {activeProjectName}
                      </span>
                    </>
                  )}
                  {route.view === 'editor' && (
                    <>
                      <span aria-hidden="true">/</span>
                      {route.projectId && (
                        <>
                          <button
                            type="button"
                            onClick={() =>
                              navigate({
                                view: 'project',
                                projectId: route.projectId!,
                              })
                            }
                            className="truncate hover:text-zinc-100 transition-colors max-w-[160px] cursor-pointer"
                          >
                            {activeProjectName}
                          </button>
                          <span aria-hidden="true">/</span>
                        </>
                      )}
                      <span className="font-medium text-zinc-200 whitespace-nowrap shrink-0">
                        Editor de Cortes
                      </span>
                    </>
                  )}
                </>
              )}
            </nav>
          </div>

          <div className="flex items-center gap-2.5 shrink-0">
            {route.view === 'home' && (
              <button
                type="button"
                onClick={() => navigate({ view: 'dashboard' })}
                className="inline-flex items-center gap-1.5 rounded-lg border border-zinc-800 bg-[#141416] px-3.5 py-2 text-xs font-medium text-zinc-200 hover:bg-zinc-800 transition-colors whitespace-nowrap shrink-0 cursor-pointer"
              >
                <FolderKanban className="h-3.5 w-3.5" />
                Dashboard
              </button>
            )}

            <button
              type="button"
              onClick={() => setNewProjectOpen(true)}
              className="inline-flex items-center gap-1.5 rounded-lg bg-indigo-600 px-3.5 py-2 text-xs font-medium text-white hover:bg-indigo-500 transition-colors whitespace-nowrap shrink-0 cursor-pointer"
            >
              <Plus className="h-3.5 w-3.5" />
              Novo Projeto
            </button>
          </div>
        </header>

        {/* Active View */}
        <main className="flex-1 overflow-y-auto">
          {route.view === 'home' && (
            <HomeView
              projectsCount={projects.length}
              onGoToDashboard={() => navigate({ view: 'dashboard' })}
              onQuickImportFile={handleQuickImportFile}
              onQuickImportUrl={handleQuickImportUrl}
              onQuickCreateDemo={handleQuickCreateDemo}
            />
          )}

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
            />
          )}

          {route.view === 'project' && (
            <ProjectWorkspace
              projectId={route.projectId}
              settings={settings}
              onBack={() => navigate({ view: 'projects' })}
              onOpenEditor={(clipId) =>
                navigate({
                  view: 'editor',
                  clipId,
                  projectId: route.projectId,
                })
              }
              onProjectsChanged={() => void loadProjects()}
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
              onClipUpdated={() => void loadProjects()}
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
    </div>
  );
}
