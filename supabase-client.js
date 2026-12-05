/*
 * ReadPass — Supabase client bridge
 *
 * Load this AFTER supabase-config.js and BEFORE v2-core.js if you want cloud
 * mode. With no config it stays disabled and the app keeps working locally.
 *
 *   <script src="supabase-config.js"></script>
 *   <script src="supabase-client.js"></script>
 *
 * The bridge exposes:
 *   window.supabaseBridge.ready          Promise that resolves after init
 *   window.supabaseBridge.enabled        true once a client exists
 *   window.supabaseBridge.signUp/signIn/signOut/getUser
 *   window.supabaseBridge.resetPassword
 *   window.supabaseBridge.updateProfile
 *   window.supabaseBridge.createFamily
 *   window.supabaseBridge.loadWorkspace/saveWorkspace
 *   window.supabaseBridge.uploadFile/signedUrl/removeFile
 *   window.supabaseBridge.onAuthStateChange
 */
(function () {
  'use strict';

  const cfg = window.READPASS_SUPABASE || {};
  const looksReal = (value) => typeof value === 'string' && value.length > 8 && !/YOUR_|YOUR-PROJECT/i.test(value);

  const bridge = {
    enabled: false,
    configured: looksReal(cfg.url) && looksReal(cfg.anonKey),
    client: null,
    ready: null,
    error: '',
    buckets: cfg.buckets || {
      documents: 'documents',
      videos: 'videos',
      avatars: 'avatars',
      chat: 'chat',
      rewards: 'rewards',
      decorations: 'decorations'
    }
  };
  window.supabaseBridge = bridge;

  function loadScript(src) {
    return new Promise((resolve, reject) => {
      const existing = document.querySelector(`script[src="${src}"]`);
      if (existing && existing.dataset.loaded === '1') { resolve(); return; }
      const script = existing || document.createElement('script');
      script.src = src;
      script.async = true;
      script.onload = () => { script.dataset.loaded = '1'; resolve(); };
      script.onerror = () => reject(new Error(`Could not load ${src}`));
      if (!existing) document.head.appendChild(script);
    });
  }

  function loadSupabaseJs() {
    // Prefer the vendored build so the Android app and an offline website work.
    // Fall back to the CDN for the single-file build or an older checkout.
    return loadScript('vendor/supabase-js.js')
      .catch(() => loadScript('https://cdn.jsdelivr.net/npm/@supabase/supabase-js@2'));
  }

  function randomId() {
    if (window.crypto && crypto.randomUUID) return crypto.randomUUID();
    const bytes = new Uint8Array(16);
    if (window.crypto && crypto.getRandomValues) crypto.getRandomValues(bytes);
    else for (let i = 0; i < bytes.length; i++) bytes[i] = Math.floor(Math.random() * 256);
    return Array.from(bytes).map(b => b.toString(16).padStart(2, '0')).join('');
  }

  function safeName(name) {
    return String(name || 'file').replace(/[^a-zA-Z0-9._-]+/g, '-').slice(-80);
  }

  async function client() {
    if (bridge.ready) await bridge.ready;
    if (!bridge.enabled || !bridge.client) throw new Error(bridge.error || 'Supabase is not configured.');
    return bridge.client;
  }

  if (bridge.configured) {
    bridge.ready = loadSupabaseJs()
      .then(() => {
        if (!window.supabase || typeof window.supabase.createClient !== 'function') {
          throw new Error('supabase-js loaded but createClient is unavailable.');
        }
        bridge.client = window.supabase.createClient(cfg.url, cfg.anonKey, {
          auth: { persistSession: true, autoRefreshToken: true, detectSessionInUrl: true }
        });
        bridge.enabled = true;
        return bridge.client;
      })
      .catch((err) => {
        bridge.error = err.message || String(err);
        console.error('[ReadPass] Supabase init failed:', bridge.error);
        return null;
      });
  } else {
    bridge.ready = Promise.resolve(null);
  }

  /* ------------------------------ auth ------------------------------ */
  bridge.signUp = async function signUp(email, password, meta, redirectTo) {
    const supabase = await client();
    const options = { data: Object.assign({ role: 'parent' }, meta || {}) };
    if (redirectTo) options.emailRedirectTo = redirectTo;
    return supabase.auth.signUp({ email, password, options });
  };

  bridge.signIn = async function signIn(email, password) {
    const supabase = await client();
    return supabase.auth.signInWithPassword({ email, password });
  };

  bridge.signInWithGoogle = async function signInWithGoogle(redirectTo) {
    const supabase = await client();
    return supabase.auth.signInWithOAuth({
      provider: 'google',
      options: redirectTo ? { redirectTo } : undefined
    });
  };

  // Native shells open the provider URL in a browser and return through a
  // custom-scheme deep link, so they must stop supabase-js from navigating.
  bridge.getGoogleOAuthUrl = async function getGoogleOAuthUrl(redirectTo) {
    const supabase = await client();
    const { data, error } = await supabase.auth.signInWithOAuth({
      provider: 'google',
      options: { redirectTo, skipBrowserRedirect: true }
    });
    if (error) throw error;
    return data && data.url;
  };

  bridge.signOut = async function signOut() {
    const supabase = await client();
    return supabase.auth.signOut();
  };

  bridge.getUser = async function getUser() {
    const supabase = await client();
    const { data, error } = await supabase.auth.getUser();
    if (error) throw error;
    return data.user;
  };

  bridge.getSession = async function getSession() {
    const supabase = await client();
    const { data, error } = await supabase.auth.getSession();
    if (error) throw error;
    return data.session;
  };

  bridge.resetPassword = async function resetPassword(email, redirectTo) {
    const supabase = await client();
    return supabase.auth.resetPasswordForEmail(email, redirectTo ? { redirectTo } : undefined);
  };

  bridge.updatePassword = async function updatePassword(password) {
    const supabase = await client();
    return supabase.auth.updateUser({ password });
  };

  bridge.updateEmail = async function updateEmail(email) {
    const supabase = await client();
    return supabase.auth.updateUser({ email });
  };

  bridge.onAuthStateChange = function onAuthStateChange(callback) {
    if (!bridge.configured) return { unsubscribe() {} };
    let subscription = { unsubscribe() {} };
    bridge.ready.then((supabase) => {
      if (!supabase) return;
      const result = supabase.auth.onAuthStateChange(callback);
      subscription = result.data.subscription;
    });
    return { unsubscribe: () => subscription.unsubscribe() };
  };

  /* ------------------------------ profiles + family ------------------------------ */
  bridge.updateProfile = async function updateProfile(patch) {
    const supabase = await client();
    const user = await bridge.getUser();
    if (!user) throw new Error('Not signed in.');
    const { data, error } = await supabase
      .from('profiles')
      .update(Object.assign({}, patch, { updated_at: new Date().toISOString() }))
      .eq('id', user.id)
      .select()
      .single();
    if (error) throw error;
    return data;
  };

  bridge.getProfile = async function getProfile() {
    const supabase = await client();
    const user = await bridge.getUser();
    if (!user) return null;
    const { data, error } = await supabase.from('profiles').select('*').eq('id', user.id).maybeSingle();
    if (error) throw error;
    return data;
  };

  bridge.upsertProfile = async function upsertProfile(patch) {
    const supabase = await client();
    const user = await bridge.getUser();
    if (!user) throw new Error('Not signed in.');
    const row = Object.assign(
      { id: user.id, email: user.email || null },
      patch || {},
      { updated_at: new Date().toISOString() }
    );
    const { data, error } = await supabase
      .from('profiles')
      .upsert(row, { onConflict: 'id' })
      .select()
      .single();
    if (error) throw error;
    return data;
  };

  bridge.createFamily = async function createFamily(name) {
    const supabase = await client();
    const { data, error } = await supabase.rpc('create_family', { family_name: name || 'My Family' });
    if (error) throw error;
    return data;
  };

  bridge.listFamilies = async function listFamilies() {
    const supabase = await client();
    const { data, error } = await supabase.from('families').select('*').order('created_at');
    if (error) throw error;
    return data || [];
  };

  /* ------------------------------ cross-device child linking ------------------------------ */
  // Parent side: create/update the cloud child row and its one-time invitation.
  bridge.upsertChildInvite = async function upsertChildInvite(payload) {
    const supabase = await client();
    const user = await bridge.getUser();
    if (!user) throw new Error('Not signed in.');
    const familyId = payload && payload.familyId;
    const localId = payload && payload.localId;
    if (!familyId || !localId) throw new Error('The cloud family is not ready yet.');

    const childRow = {
      family_id: familyId,
      local_id: localId,
      display_name: payload.name || 'Child',
      username: String(payload.username || '').toLowerCase(),
      grade: payload.grade || null,
      avatar: payload.avatar || '🧒',
      access_revoked: !!payload.accessRevoked,
      updated_at: new Date().toISOString()
    };
    // Never downgrade a link the child already completed on its own device.
    if (payload.linked) childRow.linked = true;

    const { data: child, error: childError } = await supabase
      .from('children')
      .upsert(childRow, { onConflict: 'family_id,local_id' })
      .select()
      .single();
    if (childError) throw childError;

    let invitation = null;
    if (payload.code && payload.token && payload.expiresAt) {
      const { data: existing, error: findError } = await supabase
        .from('invitations')
        .select('*')
        .eq('code', payload.code)
        .maybeSingle();
      if (findError) throw findError;

      if (existing) {
        // Keep the stored status: a used/revoked code must not become live
        // again just because another device still has it cached as active.
        invitation = existing;
        if (existing.status === 'active') {
          const { data: updated, error: updateError } = await supabase
            .from('invitations')
            .update({ expires_at: new Date(payload.expiresAt).toISOString() })
            .eq('id', existing.id)
            .select()
            .single();
          if (updateError) throw updateError;
          invitation = updated;
        }
      } else {
        const { data, error } = await supabase
          .from('invitations')
          .insert({
            family_id: familyId,
            child_id: child.id,
            code: payload.code,
            token: payload.token,
            status: 'active',
            expires_at: new Date(payload.expiresAt).toISOString()
          })
          .select()
          .single();
        if (error) throw error;
        invitation = data;
      }

      // Retire every older active code only after this one is stored.
      if (invitation && invitation.status === 'active') {
        const { error: revokeError } = await supabase
          .from('invitations')
          .update({ status: 'revoked' })
          .eq('child_id', child.id)
          .neq('id', invitation.id)
          .eq('status', 'active');
        if (revokeError) throw revokeError;
      }
    }

    return { child, invitation };
  };

  // Parent side: refresh link/access state that may have changed on a child
  // device (for example the child redeeming an invite).
  bridge.listChildren = async function listChildren(familyId) {
    const supabase = await client();
    const { data, error } = await supabase
      .from('children')
      .select('local_id, linked, access_revoked, stars, streak, display_name, username, grade, avatar')
      .eq('family_id', familyId);
    if (error) throw error;
    return data || [];
  };

  bridge.revokeInvitation = async function revokeInvitation(familyId, localId) {
    const supabase = await client();
    const { data: child, error: childError } = await supabase
      .from('children')
      .select('id')
      .eq('family_id', familyId)
      .eq('local_id', localId)
      .maybeSingle();
    if (childError) throw childError;
    if (!child) return false;
    const { error } = await supabase
      .from('invitations')
      .update({ status: 'revoked' })
      .eq('child_id', child.id)
      .eq('status', 'active');
    if (error) throw error;
    return true;
  };

  bridge.markInvitationUsed = async function markInvitationUsed(code) {
    const supabase = await client();
    const { error } = await supabase
      .from('invitations')
      .update({ status: 'used' })
      .eq('code', String(code || ''))
      .eq('status', 'active');
    if (error) throw error;
    return true;
  };

  bridge.markChildLinked = async function markChildLinked(familyId, localId) {
    const supabase = await client();
    const { error } = await supabase
      .from('children')
      .update({ linked: true, updated_at: new Date().toISOString() })
      .eq('family_id', familyId)
      .eq('local_id', localId);
    if (error) throw error;
    return true;
  };

  bridge.setChildAccess = async function setChildAccess(familyId, localId, revoked) {
    const supabase = await client();
    const { error } = await supabase
      .from('children')
      .update({ access_revoked: !!revoked, updated_at: new Date().toISOString() })
      .eq('family_id', familyId)
      .eq('local_id', localId);
    if (error) throw error;
    return true;
  };

  // Parent side: permanently remove a child. Cascades to invitations,
  // child_workspaces and devices through the table foreign keys, and makes the
  // child's access token invalid on its next load/save.
  bridge.deleteChild = async function deleteChild(familyId, localId) {
    const supabase = await client();
    const user = await bridge.getUser();
    if (!user) throw new Error('Not signed in.');
    if (!familyId || !localId) return false;
    const { data: child, error: findError } = await supabase
      .from('children')
      .select('id')
      .eq('family_id', familyId)
      .eq('local_id', localId)
      .maybeSingle();
    if (findError) throw findError;
    if (!child) return false;
    const { error } = await supabase.from('children').delete().eq('id', child.id);
    if (error) throw error;
    return true;
  };

  bridge.listChildWorkspaces = async function listChildWorkspaces(familyId) {
    const supabase = await client();
    const { data, error } = await supabase
      .from('child_workspaces')
      .select('local_id, state, updated_at')
      .eq('family_id', familyId);
    if (error) throw error;
    return data || [];
  };

  // Child side: anonymous redemption + load/save through security-definer RPCs.
  bridge.redeemInvite = async function redeemInvite(code) {
    const supabase = await client();
    const { data, error } = await supabase.rpc('readpass_redeem_invite', {
      p_code: String(code || '')
    });
    if (error) throw error;
    return data || { ok: false, error: 'Invitation could not be checked.' };
  };

  bridge.childLoad = async function childLoad(accessToken) {
    const supabase = await client();
    const { data, error } = await supabase.rpc('readpass_child_load', {
      p_token: String(accessToken || '')
    });
    if (error) throw error;
    return data || { ok: false, error: 'Child link could not be loaded.' };
  };

  bridge.childSave = async function childSave(accessToken, state) {
    const supabase = await client();
    const { data, error } = await supabase.rpc('readpass_child_save', {
      p_token: String(accessToken || ''),
      p_state: state || {}
    });
    if (error) throw error;
    return data || { ok: false };
  };

  /* ------------------------------ workspace snapshot ------------------------------ */
  // Per-user snapshot (public.workspace_snapshots). RLS ties each row to auth.uid().
  bridge.loadWorkspace = async function loadWorkspace() {
    const supabase = await client();
    const user = await bridge.getUser();
    if (!user) return null;
    const { data, error } = await supabase
      .from('workspace_snapshots')
      .select('workspace_data, updated_at')
      .eq('user_id', user.id)
      .maybeSingle();
    if (error) throw error;
    return data ? { state: data.workspace_data || {}, updatedAt: data.updated_at } : null;
  };

  bridge.saveWorkspace = async function saveWorkspace(workspaceData) {
    const supabase = await client();
    const user = await bridge.getUser();
    if (!user) throw new Error('Not signed in.');
    const payload = workspaceData && typeof workspaceData === 'object' ? workspaceData : {};
    const { error } = await supabase
      .from('workspace_snapshots')
      .upsert(
        { user_id: user.id, workspace_data: payload, updated_at: new Date().toISOString() },
        { onConflict: 'user_id' }
      );
    if (error) throw error;
    return true;
  };

  // Family-scoped snapshot kept for the normalised family tables.
  bridge.loadFamilyWorkspace = async function loadFamilyWorkspace(familyId) {
    const supabase = await client();
    const { data, error } = await supabase
      .from('family_workspaces')
      .select('state, updated_at')
      .eq('family_id', familyId)
      .maybeSingle();
    if (error) throw error;
    return data ? { state: data.state || {}, updatedAt: data.updated_at } : null;
  };

  bridge.saveFamilyWorkspace = async function saveFamilyWorkspace(familyId, state) {
    const supabase = await client();
    const { error } = await supabase
      .from('family_workspaces')
      .upsert({ family_id: familyId, state, updated_at: new Date().toISOString() }, { onConflict: 'family_id' });
    if (error) throw error;
    return true;
  };

  /* ------------------------------ storage ------------------------------ */
  bridge.uploadFile = async function uploadFile(bucket, familyId, folder, file) {
    const supabase = await client();
    const bucketName = bridge.buckets[bucket] || bucket;
    const path = `${familyId}/${folder || 'uploads'}/${Date.now()}-${randomId().slice(0, 8)}-${safeName(file.name)}`;
    const { error } = await supabase.storage.from(bucketName).upload(path, file, {
      cacheControl: '3600',
      upsert: false,
      contentType: file.type || 'application/octet-stream'
    });
    if (error) throw error;
    return { bucket: bucketName, path };
  };

  bridge.signedUrl = async function signedUrl(bucket, path, expiresIn) {
    const supabase = await client();
    const bucketName = bridge.buckets[bucket] || bucket;
    const { data, error } = await supabase.storage.from(bucketName).createSignedUrl(path, expiresIn || 3600);
    if (error) throw error;
    return data.signedUrl;
  };

  bridge.removeFile = async function removeFile(bucket, path) {
    const supabase = await client();
    const bucketName = bridge.buckets[bucket] || bucket;
    const { error } = await supabase.storage.from(bucketName).remove([path]);
    if (error) throw error;
    return true;
  };

  bridge.realtimeChannel = function realtimeChannel(name, handlers) {
    if (!bridge.client) return null;
    const channel = bridge.client.channel(name);
    (handlers || []).forEach((handler) => {
      channel.on('postgres_changes', handler.filter, handler.callback);
    });
    return channel.subscribe();
  };
})();
