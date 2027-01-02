import { useEffect } from "react";
import { BrowserRouter, Navigate, Route, Routes, useNavigate } from "react-router";
import {
  LAST_EPISODE_KEY,
  LAST_PROJECT_KEY,
  useWorkspaceContext,
  WorkspaceLayout,
} from "@/layouts/WorkspaceLayout";
import { CharactersLibraryPage } from "@/routes/CharactersLibraryPage";
import { EpisodeWorkspacePage } from "@/routes/EpisodeWorkspacePage";
import { MemesLibraryPage } from "@/routes/MemesLibraryPage";
import { ProjectCharactersPage } from "@/routes/ProjectCharactersPage";
import { ProjectEmptyPage } from "@/routes/ProjectEmptyPage";
import { ProjectsLobbyPage } from "@/routes/ProjectsLobbyPage";

function HomeRedirect() {
  const navigate = useNavigate();
  const { projects, loading } = useWorkspaceContext();

  useEffect(() => {
    if (loading) return;

    const lastProjectSlug = (() => {
      try {
        return localStorage.getItem(LAST_PROJECT_KEY);
      } catch {
        return null;
      }
    })();
    const lastEpisodeSlug = (() => {
      try {
        return localStorage.getItem(LAST_EPISODE_KEY);
      } catch {
        return null;
      }
    })();

    if (lastProjectSlug && lastEpisodeSlug) {
      const p = projects.find((x) => x.slug === lastProjectSlug);
      if (p?.episodes.some((e) => e.slug === lastEpisodeSlug)) {
        navigate(`/projects/${lastProjectSlug}/episodes/${lastEpisodeSlug}`, {
          replace: true,
        });
        return;
      }
    }

    const firstWithEpisode = projects.find((p) => p.episodes.length > 0);
    if (firstWithEpisode) {
      navigate(
        `/projects/${firstWithEpisode.slug}/episodes/${firstWithEpisode.episodes[0].slug}`,
        { replace: true },
      );
      return;
    }

    navigate("/projects", { replace: true });
  }, [loading, projects, navigate]);

  return (
    <div className="flex h-full items-center justify-center text-xs text-muted-foreground">
      正在打开工作区...
    </div>
  );
}

export function App() {
  return (
    <BrowserRouter>
      <Routes>
        <Route element={<WorkspaceLayout />}>
          <Route index element={<HomeRedirect />} />
          <Route path="/projects" element={<ProjectsLobbyPage />} />
          <Route path="/characters" element={<CharactersLibraryPage />} />
          <Route path="/memes" element={<MemesLibraryPage />} />
          <Route path="/projects/:projectSlug" element={<ProjectEmptyPage />} />
          <Route
            path="/projects/:projectSlug/characters"
            element={<ProjectCharactersPage />}
          />
          <Route
            path="/projects/:projectSlug/episodes/:episodeSlug"
            element={<EpisodeWorkspacePage />}
          />
          <Route path="*" element={<Navigate to="/" replace />} />
        </Route>
      </Routes>
    </BrowserRouter>
  );
}
