import React, { useCallback, useEffect, useRef, useState } from 'react';
import { AnimatePresence, motion } from 'motion/react';
import { ThemeProvider } from './context/ThemeContext';
import { AuthProvider, useAuth } from './context/AuthContext';
import { MessagingProvider } from './context/MessagingContext';
import { CallProvider } from './context/CallContext';
import { SocialGraphProvider } from './context/SocialGraphContext';
import { ErrorBoundary } from './components/ui/ErrorBoundary';
import { CallOverlay } from './components/calls/CallOverlay';
import {
  ActiveView,
  AppPreferences,
  CreateContentType,
  FirestorePost,
  LocalDraft,
  VybeStoryRecord,
} from './types/vybe';
import { useLocalDrafts } from './hooks/useLocalDrafts';
import { useAppPreferences } from './hooks/useAppPreferences';
import { useSocialGraph } from './hooks/useSocialGraph';
import { fetchPostById } from './services/postService';
import { FirestoreUserProfile } from './services/userService';
import { NavigationShell } from './components/navigation/NavigationShell';
import { CreateMenuModal } from './components/create/CreateMenuModal';
import { AuthModal, AuthModalMode } from './components/auth/AuthModal';
import { ProfileEditorModal } from './components/profile/ProfileEditorModal';
import { OfflineIndicator } from './components/pwa/OfflineIndicator';
import { PostDetailModal } from './components/social/PostDetailModal';
import { SharePostModal } from './components/social/SharePostModal';
import { FollowListModal, FollowListMode } from './components/social/FollowListModal';
import {
  StoryAuthorGroup,
  StoryViewerModal,
} from './components/social/StoryViewerModal';
import { HomeView } from './views/HomeView';
import { ExploreView } from './views/ExploreView';
import { CreateView } from './views/CreateView';
import { ReelsView } from './views/ReelsView';
import { ProfileView, ProfileTab } from './views/ProfileView';
import { PublicProfileView } from './views/PublicProfileView';
import { SettingsView } from './views/SettingsView';
import { NotificationsView } from './views/NotificationsView';
import { MessagesView } from './views/MessagesView';

interface VybeAppShellProps {
  preferences: AppPreferences;
  updatePreferences: (updater: (prev: AppPreferences) => AppPreferences) => void;
}

function VybeAppShell({ preferences, updatePreferences }: VybeAppShellProps) {
  const { firebaseUser, profile, syncedPreferences, needsProfileSetup } = useAuth();
  const { savedPostIdSet, busySavePostIds, toggleSave } = useSocialGraph();

  const [activeView, setActiveView] = useState<ActiveView>('home');
  const [previousView, setPreviousView] = useState<ActiveView>('home');
  const [publicProfileUid, setPublicProfileUid] = useState<string>('');

  const [createMenuOpen, setCreateMenuOpen] = useState(false);
  const [createType, setCreateType] = useState<CreateContentType>('post');
  const [createInitialHashtag, setCreateInitialHashtag] = useState<string | undefined>(undefined);
  const [exploreInitialQuery, setExploreInitialQuery] = useState<string>('');
  const [editingDraft, setEditingDraft] = useState<LocalDraft | null>(null);
  const [profileInitialTab, setProfileInitialTab] = useState<ProfileTab>('posts');

  const [pendingChatPeer, setPendingChatPeer] = useState<FirestoreUserProfile | null>(null);
  const [pendingChatId, setPendingChatId] = useState<string | null>(null);

  const [authModalOpen, setAuthModalOpen] = useState(false);
  const [authModalMode, setAuthModalMode] = useState<AuthModalMode>('login');
  const [profileEditorOpen, setProfileEditorOpen] = useState(false);
  const onboardingPromptedUidRef = useRef<string | null>(null);
  const deepLinkHandledRef = useRef(false);

  // Global Social Modals
  const [detailPost, setDetailPost] = useState<FirestorePost | null>(null);
  const [sharePost, setSharePost] = useState<FirestorePost | null>(null);
  const [followListState, setFollowListState] = useState<{
    open: boolean;
    mode: FollowListMode;
    user: FirestoreUserProfile | null;
  }>({ open: false, mode: 'followers', user: null });

  const [storyViewerState, setStoryViewerState] = useState<{
    open: boolean;
    groups: StoryAuthorGroup[];
    initialAuthorId: string | null;
  }>({ open: false, groups: [], initialAuthorId: null });
  const [viewedStoryIds, setViewedStoryIds] = useState<Set<string>>(() => new Set());

  const { drafts, saveDraft, deleteDraft } = useLocalDrafts();

  // Sync Firestore private settings into local preference state when loaded
  useEffect(() => {
    if (!syncedPreferences) return;
    updatePreferences((prev) => ({
      ...prev,
      ...syncedPreferences,
      privateAccount: profile ? profile.isPrivate : prev.privateAccount,
    }));
  }, [syncedPreferences, profile, updatePreferences]);

  // Prompt newly signed-in users once to verify email & claim their unique @username
  useEffect(() => {
    if (
      firebaseUser &&
      needsProfileSetup &&
      onboardingPromptedUidRef.current !== firebaseUser.uid
    ) {
      onboardingPromptedUidRef.current = firebaseUser.uid;
      setProfileEditorOpen(true);
    }
    if (!firebaseUser) {
      onboardingPromptedUidRef.current = null;
      setViewedStoryIds(new Set());
    }
  }, [firebaseUser, needsProfileSetup]);

  // Handle shared post (?post=<id>) or profile (?user=<uid>) links after sign-in
  useEffect(() => {
    if (!firebaseUser || deepLinkHandledRef.current || typeof window === 'undefined') return;
    const params = new URLSearchParams(window.location.search);
    const sharedPostId = params.get('post');
    const sharedUserId = params.get('user');
    if (!sharedPostId && !sharedUserId) return;

    deepLinkHandledRef.current = true;
    if (sharedPostId) {
      void fetchPostById(sharedPostId).then((post) => {
        if (post) setDetailPost(post);
      });
    } else if (sharedUserId) {
      if (sharedUserId === firebaseUser.uid) {
        setActiveView('profile');
      } else {
        setPublicProfileUid(sharedUserId);
        setActiveView('public-profile');
      }
    }

    params.delete('post');
    params.delete('user');
    const remaining = params.toString();
    const nextUrl = `${window.location.pathname}${remaining ? `?${remaining}` : ''}${window.location.hash}`;
    window.history.replaceState({}, '', nextUrl);
  }, [firebaseUser]);

  const openAuthModal = (mode: AuthModalMode = 'login') => {
    setAuthModalMode(mode);
    setAuthModalOpen(true);
  };

  const handleNavigate = (view: ActiveView) => {
    setActiveView(view);
    if (view !== 'create') {
      setEditingDraft(null);
      setCreateInitialHashtag(undefined);
    }
    if (view !== 'explore' && view !== 'search') {
      setExploreInitialQuery('');
    }
    if (view === 'profile') {
      setProfileInitialTab('posts');
    }
    window.scrollTo({ top: 0, behavior: 'instant' });
  };

  const handleOpenProfile = useCallback(
    (uid: string) => {
      if (!uid) return;
      if (firebaseUser && uid === firebaseUser.uid) {
        setProfileInitialTab('posts');
        setActiveView('profile');
      } else {
        setActiveView((current) => {
          if (current !== 'public-profile') {
            setPreviousView(current);
          }
          return 'public-profile';
        });
        setPublicProfileUid(uid);
      }
      window.scrollTo({ top: 0, behavior: 'instant' });
    },
    [firebaseUser]
  );

  const handleStartCreate = (type: CreateContentType, initialHashtag?: string) => {
    setCreateMenuOpen(false);
    setEditingDraft(null);
    setCreateType(type);
    setCreateInitialHashtag(initialHashtag);
    setActiveView('create');
    window.scrollTo({ top: 0, behavior: 'instant' });
  };

  const handleOpenDraft = (draft: LocalDraft) => {
    setCreateMenuOpen(false);
    setEditingDraft(draft);
    setCreateType(draft.type);
    setCreateInitialHashtag(undefined);
    setActiveView('create');
    window.scrollTo({ top: 0, behavior: 'instant' });
  };

  const handleViewDraftsInProfile = () => {
    setProfileInitialTab('drafts');
    setActiveView('profile');
    window.scrollTo({ top: 0, behavior: 'instant' });
  };

  const handleStartChatWithUser = (targetUser: FirestoreUserProfile) => {
    setPendingChatId(null);
    setPendingChatPeer(targetUser);
    setActiveView('messages');
    window.scrollTo({ top: 0, behavior: 'instant' });
  };

  const handleOpenChatFromNotification = (chatId: string) => {
    setPendingChatPeer(null);
    setPendingChatId(chatId);
    setActiveView('messages');
    window.scrollTo({ top: 0, behavior: 'instant' });
  };

  const handleOpenPostById = async (postId: string) => {
    const post = await fetchPostById(postId);
    if (post) {
      setDetailPost(post);
    }
  };

  const handleSearchTag = (tag: string) => {
    setExploreInitialQuery(tag);
    setActiveView('search');
    window.scrollTo({ top: 0, behavior: 'instant' });
  };

  const handleOpenFollowList = (mode: FollowListMode, user: FirestoreUserProfile) => {
    setFollowListState({ open: true, mode, user });
  };

  const handleOpenStoryViewer = (groups: StoryAuthorGroup[], initialAuthorId: string) => {
    setStoryViewerState({ open: true, groups, initialAuthorId });
  };

  const handleOpenUserStories = (authorId: string, stories: VybeStoryRecord[]) => {
    if (stories.length === 0) return;
    const first = stories[0];
    const singleGroup: StoryAuthorGroup = {
      authorId,
      authorUsername: first.authorUsername,
      authorDisplayName: first.authorDisplayName,
      authorPhotoURL: first.authorPhotoURL,
      stories,
    };
    setStoryViewerState({
      open: true,
      groups: [singleGroup],
      initialAuthorId: authorId,
    });
  };

  const handleMarkStoryViewed = useCallback((storyId: string) => {
    setViewedStoryIds((prev) => {
      if (prev.has(storyId)) return prev;
      const next = new Set(prev);
      next.add(storyId);
      return next;
    });
  }, []);

  const handleDeletedStoryInModal = (storyId: string) => {
    setStoryViewerState((prev) => ({
      ...prev,
      groups: prev.groups
        .map((g) => ({
          ...g,
          stories: g.stories.filter((s) => s.id !== storyId),
        }))
        .filter((g) => g.stories.length > 0),
    }));
  };

  const handlePublished = (type: CreateContentType) => {
    if (type === 'reel') {
      handleNavigate('reels');
    } else {
      handleNavigate('home');
    }
  };

  return (
    <>
      <NavigationShell
        activeView={activeView}
        onNavigate={handleNavigate}
        onOpenCreateMenu={() => setCreateMenuOpen(true)}
        draftsCount={drafts.length}
      >
        <AnimatePresence mode="wait">
          <motion.div
            key={activeView === 'public-profile' ? `public-profile_${publicProfileUid}` : activeView}
            initial={{ opacity: 0, y: 6 }}
            animate={{ opacity: 1, y: 0 }}
            exit={{ opacity: 0, y: -4 }}
            transition={{ duration: 0.16, ease: [0.16, 1, 0.3, 1] }}
            className="w-full"
          >
            {activeView === 'home' && (
              <HomeView
                drafts={drafts}
                viewedStoryIds={viewedStoryIds}
                onNavigate={handleNavigate}
                onStartCreate={handleStartCreate}
                onOpenDraft={handleOpenDraft}
                onOpenAuthModal={() => openAuthModal('login')}
                onOpenProfileEditor={() => setProfileEditorOpen(true)}
                onOpenProfile={handleOpenProfile}
                onOpenPostDetail={setDetailPost}
                onSharePost={setSharePost}
                onSearchTag={handleSearchTag}
                onOpenStoryViewer={handleOpenStoryViewer}
              />
            )}

            {(activeView === 'explore' || activeView === 'search') && (
              <ExploreView
                mode={activeView === 'search' ? 'search' : 'discover'}
                initialQuery={exploreInitialQuery}
                drafts={drafts}
                onNavigate={handleNavigate}
                onStartCreate={handleStartCreate}
                onOpenDraft={handleOpenDraft}
                onOpenAuthModal={() => openAuthModal('login')}
                onStartChatWithUser={handleStartChatWithUser}
                onOpenProfile={handleOpenProfile}
                onOpenPostDetail={setDetailPost}
              />
            )}

            {activeView === 'create' && (
              <CreateView
                initialType={createType}
                initialHashtag={createInitialHashtag}
                editingDraft={editingDraft}
                onSaveDraft={saveDraft}
                onDeleteDraft={deleteDraft}
                onPreviewInReels={() => handleNavigate('reels')}
                onViewDraftsInProfile={handleViewDraftsInProfile}
                onOpenAuthModal={() => openAuthModal('login')}
                onOpenProfileEditor={() => setProfileEditorOpen(true)}
                onPublished={handlePublished}
              />
            )}

            {activeView === 'reels' && (
              <ReelsView
                drafts={drafts}
                onStartCreate={handleStartCreate}
                onOpenDraft={handleOpenDraft}
                onOpenProfile={handleOpenProfile}
                onOpenPostDetail={setDetailPost}
                onSharePost={setSharePost}
                onOpenAuthModal={() => openAuthModal('login')}
              />
            )}

            {activeView === 'profile' && (
              <ProfileView
                drafts={drafts}
                initialTab={profileInitialTab}
                onNavigate={handleNavigate}
                onStartCreate={handleStartCreate}
                onOpenDraft={handleOpenDraft}
                onDeleteDraft={deleteDraft}
                onOpenAuthModal={openAuthModal}
                onOpenProfileEditor={() => setProfileEditorOpen(true)}
                onOpenFollowList={handleOpenFollowList}
                onOpenPostDetail={setDetailPost}
                onOpenUserStories={handleOpenUserStories}
              />
            )}

            {activeView === 'public-profile' && publicProfileUid && (
              <PublicProfileView
                targetUid={publicProfileUid}
                onBack={() =>
                  handleNavigate(previousView === 'public-profile' ? 'explore' : previousView)
                }
                onStartChatWithUser={handleStartChatWithUser}
                onOpenAuthModal={() => openAuthModal('login')}
                onOpenFollowList={handleOpenFollowList}
                onOpenPostDetail={setDetailPost}
                onOpenUserStories={handleOpenUserStories}
              />
            )}

            {activeView === 'settings' && (
              <SettingsView
                preferences={preferences}
                onUpdatePreferences={updatePreferences}
                onBack={() => handleNavigate('profile')}
                onOpenAuthModal={() => openAuthModal('login')}
                onOpenProfileEditor={() => setProfileEditorOpen(true)}
              />
            )}

            {activeView === 'notifications' && (
              <NotificationsView
                onNavigate={handleNavigate}
                onOpenAuthModal={() => openAuthModal('login')}
                onOpenChatFromNotification={handleOpenChatFromNotification}
                onOpenProfile={handleOpenProfile}
                onOpenPostById={(id) => void handleOpenPostById(id)}
              />
            )}

            {activeView === 'messages' && (
              <MessagesView
                onNavigate={handleNavigate}
                onOpenAuthModal={() => openAuthModal('login')}
                onOpenProfile={handleOpenProfile}
                pendingPeer={pendingChatPeer}
                pendingChatId={pendingChatId}
                onConsumePendingTarget={() => {
                  setPendingChatPeer(null);
                  setPendingChatId(null);
                }}
              />
            )}
          </motion.div>
        </AnimatePresence>
      </NavigationShell>

      <CreateMenuModal
        open={createMenuOpen}
        onClose={() => setCreateMenuOpen(false)}
        onSelectType={(type) => handleStartCreate(type)}
      />

      <AuthModal
        open={authModalOpen}
        initialMode={authModalMode}
        onClose={() => setAuthModalOpen(false)}
      />

      <ProfileEditorModal
        open={profileEditorOpen}
        isOnboarding={needsProfileSetup}
        preferences={preferences}
        onClose={() => setProfileEditorOpen(false)}
      />

      <PostDetailModal
        open={Boolean(detailPost)}
        post={detailPost}
        saved={detailPost ? savedPostIdSet.has(detailPost.id) : false}
        busySave={detailPost ? busySavePostIds.has(detailPost.id) : false}
        onClose={() => setDetailPost(null)}
        onOpenProfile={handleOpenProfile}
        onToggleSave={toggleSave}
        onShare={setSharePost}
        onDeleted={() => setDetailPost(null)}
        onOpenAuthModal={() => openAuthModal('login')}
      />

      <SharePostModal
        open={Boolean(sharePost)}
        post={sharePost}
        onClose={() => setSharePost(null)}
        onOpenAuthModal={() => openAuthModal('login')}
      />

      <FollowListModal
        open={followListState.open}
        initialMode={followListState.mode}
        targetUser={followListState.user}
        onClose={() => setFollowListState((prev) => ({ ...prev, open: false }))}
        onOpenProfile={handleOpenProfile}
        onStartChatWithUser={handleStartChatWithUser}
      />

      <StoryViewerModal
        open={storyViewerState.open}
        groups={storyViewerState.groups}
        initialAuthorId={storyViewerState.initialAuthorId}
        onStoryViewed={handleMarkStoryViewed}
        onClose={() => setStoryViewerState((prev) => ({ ...prev, open: false }))}
        onOpenProfile={handleOpenProfile}
        onDeletedStory={handleDeletedStoryInModal}
      />

      <OfflineIndicator />
      <CallOverlay />
    </>
  );
}

function VybeProviders() {
  const { preferences, updatePreferences } = useAppPreferences();
  return (
    <SocialGraphProvider>
      <MessagingProvider preferences={preferences}>
        <CallProvider>
          <VybeAppShell preferences={preferences} updatePreferences={updatePreferences} />
        </CallProvider>
      </MessagingProvider>
    </SocialGraphProvider>
  );
}

export default function App() {
  return (
    <ErrorBoundary>
      <ThemeProvider>
        <AuthProvider>
          <VybeProviders />
        </AuthProvider>
      </ThemeProvider>
    </ErrorBoundary>
  );
}
