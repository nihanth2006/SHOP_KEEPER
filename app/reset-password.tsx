import React, { useEffect, useRef, useState } from 'react';
import {
  ActivityIndicator,
  KeyboardAvoidingView,
  Platform,
  Pressable,
  ScrollView,
  StyleSheet,
  Text,
  TextInput,
  View,
} from '@/theme/newThemedReactNative';
import { useRouter } from 'expo-router';
import * as Linking from 'expo-linking';
import { Ionicons } from '@expo/vector-icons';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { Burgundy, Colors, Fonts, Radii, Shadows, WebGlassStyle } from '@/constants/theme';
import { BrandMark } from '@/components/common/BrandMark';
import { BurgundyCanvas } from '@/components/common/BurgundyCanvas';
import { FrostedBackdrop } from '@/components/common/FrostedBackdrop';
import { Button } from '@/components/common/Button';
import { supabase } from '@/lib/supabase';
import { customerSupabaseRepository } from '@/data/repositories/customerSupabaseRepository';
import { useAppStore } from '@/store/useAppStore';
import { clearRecoveryMarker, hasRecoveryMarker, markRecovery } from '@/lib/newRecoveryMarker';
import { describeUpdateError, parseRecoveryLink } from '@/services/newPasswordRecoveryRules';
import { LIMITS, validateNewPassword, validatePasswordConfirmation } from '@/services/newValidationRules';

type RecoveryStatus = 'verifying' | 'ready' | 'error';

function formatRecoveryError(rawMessage?: string | null, errorCode?: string | null): string {
  const code = (errorCode || '').toLowerCase();
  const msg = (rawMessage || '').trim();
  if (
    code === 'otp_expired' ||
    msg.toLowerCase().includes('expired') ||
    msg.toLowerCase().includes('already been used') ||
    msg.toLowerCase().includes('invalid')
  ) {
    return 'This password reset link is invalid, has expired, or has already been used. Request a new reset link below.';
  }
  return (
    msg ||
    'Unable to verify your password reset link. Please request a new password reset email.'
  );
}

export default function ResetPasswordScreen() {
  const router = useRouter();
  const insets = useSafeAreaInsets();
  const showToast = useAppStore((s) => s.showToast);
  const signOut = useAppStore((s) => s.signOut);
  const setPasswordRecoveryActive = useAppStore((s) => s.setPasswordRecoveryActive);

  const [status, setStatus] = useState<RecoveryStatus>('verifying');
  const [statusError, setStatusError] = useState<string | null>(null);
  const [accountEmail, setAccountEmail] = useState<string | null>(null);

  // New password form state
  const [newPassword, setNewPassword] = useState('');
  const [confirmPassword, setConfirmPassword] = useState('');
  const [showNewPassword, setShowNewPassword] = useState(false);
  const [showConfirmPassword, setShowConfirmPassword] = useState(false);
  const [formError, setFormError] = useState<string | null>(null);
  const [submitting, setSubmitting] = useState(false);

  // Request new link form state (shown when link expired / invalid / already used)
  const [requestEmail, setRequestEmail] = useState('');
  const [requestBusy, setRequestBusy] = useState(false);
  const [requestFeedback, setRequestFeedback] = useState<{ ok: boolean; text: string } | null>(
    null
  );

  const submittingRef = useRef(false);
  // On phones the recovery link opens the app as a deep link; on the web it is the page address.
  const openedUrl = Linking.useURL();
  // The web reads window.location below; re-running on the hook's late value would overwrite the result.
  const deepLink = Platform.OS === 'web' ? null : openedUrl;

  useEffect(() => {
    if (!supabase) {
      setStatus('error');
      setStatusError('Supabase authentication is not configured.');
      return;
    }

    const client = supabase;
    let active = true;

    const markReady = (email?: string | null) => {
      if (!active) return;
      markRecovery();
      setPasswordRecoveryActive(true);
      if (email) setAccountEmail(email);
      setStatusError(null);
      setStatus('ready');
    };

    const markError = (message: string) => {
      if (!active) return;
      clearRecoveryMarker();
      setPasswordRecoveryActive(false);
      setStatusError(message);
      setStatus('error');
    };

    const { data: authSub } = client.auth.onAuthStateChange((event, session) => {
      if (event === 'PASSWORD_RECOVERY') markReady(session?.user?.email ?? null);
    });

    const verifyRecoverySession = async () => {
      try {
        const onWeb = Platform.OS === 'web' && typeof window !== 'undefined';
        const url = onWeb ? window.location.href : (deepLink ?? '');
        const link = parseRecoveryLink(url);
        const cleanAddress = () => {
          if (onWeb) window.history.replaceState({}, document.title, window.location.pathname);
        };

        if (link.kind === 'error') {
          cleanAddress();
          markError(formatRecoveryError(link.description, link.code));
          return;
        }

        // Waits for the client to finish reading the address itself.
        const current = (await client.auth.getSession()).data.session;

        // Only a session that came from a recovery link may set a new password here.
        if (current && (hasRecoveryMarker() || useAppStore.getState().passwordRecoveryActive)) {
          cleanAddress();
          markReady(current.user?.email ?? null);
          return;
        }

        if (link.kind !== 'none') {
          const { data, error } =
            link.kind === 'tokens'
              ? await client.auth.setSession({ access_token: link.accessToken, refresh_token: link.refreshToken })
              : link.kind === 'tokenHash'
                ? await client.auth.verifyOtp({ token_hash: link.tokenHash, type: 'recovery' })
                : await client.auth.exchangeCodeForSession(link.code);
          cleanAddress();
          if (error || !data.session) {
            markError(formatRecoveryError(error?.message));
            return;
          }
          markReady(data.session.user?.email ?? null);
          return;
        }

        markError(
          'Open this screen from the link in your password reset email. If the link is old or already used, request a new one.'
        );
      } catch (err: any) {
        markError(formatRecoveryError(err?.message));
      }
    };

    void verifyRecoverySession();

    return () => {
      active = false;
      authSub.subscription.unsubscribe();
    };
  }, [deepLink, setPasswordRecoveryActive]);

  /** Leaving without finishing also ends the temporary recovery session. */
  const handleBackToSignIn = async () => {
    if (hasRecoveryMarker() || useAppStore.getState().passwordRecoveryActive) {
      clearRecoveryMarker();
      setPasswordRecoveryActive(false);
      await supabase?.auth.signOut({ scope: 'local' }).catch(() => {});
      signOut();
    }
    router.replace('/auth/login');
  };

  const handleUpdatePassword = async () => {
    if (submittingRef.current) return;
    setFormError(null);

    const invalid = validateNewPassword(newPassword) ?? validatePasswordConfirmation(newPassword, confirmPassword);
    if (invalid) {
      setFormError(invalid);
      return;
    }
    if (!supabase) {
      setFormError('Supabase authentication is not configured.');
      return;
    }

    submittingRef.current = true;
    setSubmitting(true);
    try {
      const { error } = await supabase.auth.updateUser({ password: newPassword });
      if (error) {
        const problem = describeUpdateError(error);
        if (problem.expired) {
          clearRecoveryMarker();
          setPasswordRecoveryActive(false);
          setStatusError(problem.message);
          setStatus('error');
          return;
        }
        setFormError(problem.message);
        return;
      }

      clearRecoveryMarker();
      setPasswordRecoveryActive(false);
      // Ends every session for this account, so anyone signed in with the old password is signed out.
      await supabase.auth.signOut({ scope: 'global' }).catch(() => {});
      signOut();
      showToast('Password updated successfully.');
      router.replace('/auth/login?reset=success');
    } catch (err: any) {
      setFormError(describeUpdateError({ message: err?.message ?? 'network' }).message);
    } finally {
      submittingRef.current = false;
      setSubmitting(false);
    }
  };

  const handleRequestNewLink = async () => {
    if (requestBusy) return;
    setRequestBusy(true);
    setRequestFeedback(null);
    const res = await customerSupabaseRepository.resetPasswordForEmail(requestEmail);
    setRequestBusy(false);
    setRequestFeedback({ ok: res.ok, text: res.message });
  };

  return (
    <BurgundyCanvas style={styles.flex}>
      <KeyboardAvoidingView
        style={styles.flex}
        behavior={Platform.OS === 'ios' ? 'padding' : undefined}
      >
        <ScrollView
          style={styles.root}
          contentContainerStyle={[
            styles.scroll,
            { paddingTop: Math.max(insets.top, 24) + 16, paddingBottom: Math.max(insets.bottom, 28) },
          ]}
          keyboardShouldPersistTaps="handled"
        >
          <View style={styles.brandWrap}>
            <BrandMark />
          </View>

          {status === 'verifying' && (
            <View style={styles.card}>
              <FrostedBackdrop variant="elevated" intensity={28} />
              <View style={styles.verifyingBox}>
                <ActivityIndicator size="large" color={Burgundy.gold} />
                <Text style={styles.titleCenter}>Verifying reset link...</Text>
                <Text style={styles.subtitleCenter}>
                  Validating your Supabase password recovery session. Please wait a moment.
                </Text>
              </View>
            </View>
          )}

          {status === 'ready' && (
            <>
              <View style={styles.titleBlock}>
                <Text style={styles.kicker}>PASSWORD RECOVERY</Text>
                <Text style={styles.title}>Create a new password</Text>
                <Text style={styles.subtitle}>
                  {accountEmail
                    ? `Enter a new password for ${accountEmail}. After saving, you will sign in with your updated credentials.`
                    : 'Enter and confirm your new password below. After saving, you will be redirected to Sign In.'}
                </Text>
              </View>

              {formError && (
                <View style={styles.errorBanner}>
                  <Ionicons name="alert-circle" size={18} color={Burgundy.redText} />
                  <Text style={styles.errorBannerText}>{formError}</Text>
                </View>
              )}

              <View style={styles.card}>
                <FrostedBackdrop variant="elevated" intensity={28} />
                <View style={styles.fieldGroup}>
                  <Text style={styles.label}>New password (min. 8 characters)</Text>
                  <View style={styles.passwordBox}>
                    <TextInput
                      value={newPassword}
                      onChangeText={(text) => {
                        if (formError) setFormError(null);
                        setNewPassword(text);
                      }}
                      placeholder="Enter new password"
                      placeholderTextColor={Burgundy.creamMuted}
                      secureTextEntry={!showNewPassword}
                      autoComplete="new-password"
                      maxLength={LIMITS.passwordMaxBytes}
                      style={styles.passwordInput}
                    />
                    <Pressable
                      onPress={() => setShowNewPassword((v) => !v)}
                      hitSlop={8}
                      accessibilityLabel={showNewPassword ? 'Hide password' : 'Show password'}
                    >
                      <View style={styles.showBtnRow}>
                        <Ionicons
                          name={showNewPassword ? 'eye-off-outline' : 'eye-outline'}
                          size={16}
                          color={Burgundy.goldLight}
                        />
                        <Text style={styles.showBtn}>{showNewPassword ? 'Hide' : 'Show'}</Text>
                      </View>
                    </Pressable>
                  </View>
                </View>

                <View style={styles.fieldGroup}>
                  <Text style={styles.label}>Confirm new password</Text>
                  <View style={styles.passwordBox}>
                    <TextInput
                      value={confirmPassword}
                      onChangeText={(text) => {
                        if (formError) setFormError(null);
                        setConfirmPassword(text);
                      }}
                      placeholder="Re-enter new password"
                      placeholderTextColor={Burgundy.creamMuted}
                      secureTextEntry={!showConfirmPassword}
                      autoComplete="new-password"
                      maxLength={LIMITS.passwordMaxBytes}
                      style={styles.passwordInput}
                    />
                    <Pressable
                      onPress={() => setShowConfirmPassword((v) => !v)}
                      hitSlop={8}
                      accessibilityLabel={
                        showConfirmPassword ? 'Hide confirm password' : 'Show confirm password'
                      }
                    >
                      <View style={styles.showBtnRow}>
                        <Ionicons
                          name={showConfirmPassword ? 'eye-off-outline' : 'eye-outline'}
                          size={16}
                          color={Burgundy.goldLight}
                        />
                        <Text style={styles.showBtn}>{showConfirmPassword ? 'Hide' : 'Show'}</Text>
                      </View>
                    </Pressable>
                  </View>
                </View>

                <View style={styles.actionsWrap}>
                  <Button
                    title="Update Password"
                    fullWidth
                    loading={submitting}
                    onPress={handleUpdatePassword}
                  />
                </View>
              </View>
            </>
          )}

          {status === 'error' && (
            <>
              <View style={styles.titleBlock}>
                <Text style={styles.kicker}>LINK EXPIRED OR INVALID</Text>
                <Text style={styles.title}>Reset link cannot be used</Text>
                <Text style={styles.subtitle}>
                  For security, password reset links work only once and expire quickly. Request a fresh link below.
                </Text>
              </View>

              {statusError && (
                <View style={styles.errorBanner}>
                  <Ionicons name="alert-circle" size={18} color={Burgundy.redText} />
                  <Text style={styles.errorBannerText}>{statusError}</Text>
                </View>
              )}

              <View style={styles.card}>
                <FrostedBackdrop variant="elevated" intensity={28} />
                <View style={styles.fieldGroup}>
                  <Text style={styles.label}>Registered email address</Text>
                  <TextInput
                    value={requestEmail}
                    onChangeText={(txt) => {
                      if (requestFeedback) setRequestFeedback(null);
                      setRequestEmail(txt);
                    }}
                    placeholder="name@company.in"
                    placeholderTextColor={Burgundy.creamMuted}
                    autoCapitalize="none"
                    keyboardType="email-address"
                    autoComplete="email"
                    maxLength={LIMITS.email}
                    style={styles.input}
                  />
                </View>

                {requestFeedback && (
                  <View
                    style={[
                      styles.feedbackBox,
                      requestFeedback.ok ? styles.feedbackOk : styles.feedbackErr,
                    ]}
                  >
                    <Ionicons
                      name={requestFeedback.ok ? 'checkmark-circle' : 'alert-circle'}
                      size={16}
                      color={requestFeedback.ok ? Burgundy.mintText : Burgundy.redText}
                    />
                    <Text
                      style={[
                        styles.feedbackText,
                        { color: requestFeedback.ok ? Burgundy.mintText : Burgundy.redText },
                      ]}
                    >
                      {requestFeedback.text}
                    </Text>
                  </View>
                )}

                <Button
                  title="Request New Reset Link"
                  fullWidth
                  loading={requestBusy}
                  onPress={handleRequestNewLink}
                />
              </View>
            </>
          )}

          <Pressable onPress={handleBackToSignIn} style={styles.backLinkBtn}>
            <Ionicons name="arrow-back" size={15} color={Burgundy.goldLight} />
            <Text style={styles.backLinkText}>Back to Sign In</Text>
          </Pressable>
        </ScrollView>
      </KeyboardAvoidingView>
    </BurgundyCanvas>
  );
}

const styles = StyleSheet.create({
  flex: { flex: 1 },
  root: {
    flex: 1,
    backgroundColor: 'transparent',
  },
  scroll: {
    paddingHorizontal: 22,
    width: '100%',
    maxWidth: 460,
    alignSelf: 'center',
  },
  brandWrap: {
    alignItems: 'center',
    marginTop: 10,
    marginBottom: 24,
  },
  titleBlock: {
    marginBottom: 18,
  },
  kicker: {
    fontFamily: Fonts.sansBold,
    fontSize: 10,
    letterSpacing: 1.2,
    color: Burgundy.goldLight,
  },
  title: {
    fontFamily: Fonts.serif,
    fontSize: 30,
    lineHeight: 34,
    color: Burgundy.cream,
    marginTop: 6,
    marginBottom: 6,
  },
  subtitle: {
    fontFamily: Fonts.sans,
    fontSize: 13,
    lineHeight: 19,
    color: Burgundy.creamSoft,
  },
  verifyingBox: {
    alignItems: 'center',
    paddingVertical: 20,
    gap: 10,
  },
  titleCenter: {
    fontFamily: Fonts.serif,
    fontSize: 22,
    color: Burgundy.cream,
    textAlign: 'center',
  },
  subtitleCenter: {
    fontFamily: Fonts.sans,
    fontSize: 13,
    lineHeight: 19,
    color: Burgundy.creamSoft,
    textAlign: 'center',
  },
  errorBanner: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    padding: 12,
    borderRadius: Radii.md,
    backgroundColor: Burgundy.redBg,
    borderWidth: 1,
    borderColor: Burgundy.redBorder,
    marginBottom: 14,
  },
  errorBannerText: {
    flex: 1,
    fontFamily: Fonts.sansMedium,
    fontSize: 12,
    lineHeight: 17,
    color: Burgundy.redText,
  },
  card: {
    backgroundColor: Burgundy.glass,
    borderWidth: 1,
    borderColor: Burgundy.glassBorderBright,
    borderRadius: Radii.xl,
    padding: 18,
    overflow: 'hidden',
    position: 'relative',
    ...Shadows.card,
    ...WebGlassStyle.card(24),
  },
  fieldGroup: {
    marginBottom: 14,
  },
  label: {
    fontFamily: Fonts.sansBold,
    fontSize: 12,
    color: Burgundy.cream,
    marginBottom: 6,
  },
  input: {
    height: 48,
    borderWidth: 1,
    borderColor: Burgundy.glassBorder,
    borderRadius: Radii.md,
    backgroundColor: Burgundy.glassInput,
    paddingHorizontal: 13,
    fontFamily: Fonts.sans,
    fontSize: 13,
    color: Burgundy.cream,
    ...WebGlassStyle.input(14),
  },
  passwordBox: {
    height: 48,
    borderWidth: 1,
    borderColor: Burgundy.glassBorder,
    borderRadius: Radii.md,
    backgroundColor: Burgundy.glassInput,
    paddingHorizontal: 13,
    flexDirection: 'row',
    alignItems: 'center',
    ...WebGlassStyle.input(14),
  },
  passwordInput: {
    flex: 1,
    fontFamily: Fonts.sans,
    fontSize: 13,
    color: Burgundy.cream,
  },
  showBtnRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
    paddingLeft: 10,
  },
  showBtn: {
    fontFamily: Fonts.sansBold,
    fontSize: 12,
    color: Burgundy.goldLight,
  },
  actionsWrap: {
    marginTop: 6,
  },
  feedbackBox: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    marginBottom: 14,
    padding: 10,
    borderRadius: Radii.md,
    borderWidth: 1,
  },
  feedbackOk: {
    backgroundColor: Burgundy.mintBg,
    borderColor: Burgundy.mintBorder,
  },
  feedbackErr: {
    backgroundColor: Burgundy.redBg,
    borderColor: Burgundy.redBorder,
  },
  feedbackText: {
    flex: 1,
    fontFamily: Fonts.sansMedium,
    fontSize: 12,
    lineHeight: 17,
  },
  backLinkBtn: {
    marginTop: 22,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 6,
    paddingVertical: 10,
  },
  backLinkText: {
    fontFamily: Fonts.sansBold,
    fontSize: 13,
    color: Burgundy.goldLight,
  },
});
