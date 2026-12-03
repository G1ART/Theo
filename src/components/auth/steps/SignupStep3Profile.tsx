"use client";

/**
 * Signup v2 · Step 3 (Profile card) — wireframe pixel-fidelity pass
 * (2026-08-20). Phase 1 behavior preserved with the field-set the
 * designer's updated wireframes ask for.
 *
 * Fields collected on Step 3 (Name moved to Step 2 in this pass):
 *   - avatar file       (optional — kept in memory as a `File`; uploaded
 *                        to `artworks/{userId}/profile/avatar/...` after
 *                        `signUpWithPassword` establishes a session)
 *   - gender            (OvalSelect, optional — woman / man / non_binary
 *                        / prefer_not_to_say; free-form text column)
 *   - age band          (OvalSelect, optional — reuses TAXONOMY.ageBandOptions;
 *                        wireframe switched this from PillRadio → select)
 *   - main_role         ("Primary Role*" · OvalSelect, ROLE_KEYS; required)
 *   - secondary_role    ("Secondary Role" · OvalSelect, optional; must
 *                        differ from primary — dropped silently otherwise)
 *   - is_public         (WideRadio, Public / Private, defaults to Public)
 *   - username          (OvalInput, `@` prefix, 300ms debounce; error
 *                        only on collision per §11.3)
 *
 * On submit:
 *   1. `signUpWithPassword` with the email + password + full_name
 *      captured in Steps 1 / 2. Anti-enumeration duplicate detection
 *      uses Supabase's "empty identities" signal — a known-email
 *      falls back to `signInWithPassword` and, on failure, surfaces
 *      the "we found an account" hint.
 *   2. If a session is established, upload the avatar file (best-
 *      effort — a failure just skips avatar_url), then call
 *      `saveProfileUnified` with { username, display_name,
 *      full_name, main_role, roles: [main, secondary].filter(Boolean),
 *      age_band, gender, is_public, avatar_url, tos_accepted_at: "true",
 *      profile_completed_at: "true" }.
 *   3. Advance to Step 4 (optional artwork quick-start). Draft is
 *      NOT cleared yet — Step 4 still reads `mainRole` for its
 *      role-aware copy.
 */

import {
  FormEvent,
  useCallback,
  useEffect,
  useMemo,
  useRef,
  useState,
} from "react";
import { useRouter } from "next/navigation";
import { OvalInput } from "@/components/auth/primitives/OvalInput";
import { OvalSelect } from "@/components/auth/primitives/OvalSelect";
import { PillRadio } from "@/components/auth/primitives/PillRadio";
import { PillButton } from "@/components/auth/primitives/PillButton";
import { useT } from "@/lib/i18n/useT";
import { TAXONOMY } from "@/lib/profile/taxonomy";
import { ROLE_KEYS } from "@/lib/identity/roles";
import { EmailConfirmWait } from "@/components/auth/EmailConfirmWait";
import {
  signUpWithPassword,
  signInWithPassword,
  deliverSignupConfirmation,
  getMyAuthState,
  isUnconfirmedAuthError,
} from "@/lib/supabase/auth";
import {
  isSignupMailRejectCode,
  type SignupMailRejectCode,
} from "@/lib/email/signupDelivery";
import { routeByAuthState } from "@/lib/identity/routing";
import {
  fetchSignupEmailStep,
  loginUrlForFinishedSignup,
} from "@/lib/auth/signupEmailStep";
import { useFinishedSignupRedirect } from "../useFinishedSignupRedirect";
import { saveProfileUnified } from "@/lib/supabase/profileSaveUnified";
import {
  checkUsernameAvailability,
  type UsernameAvailabilityReason,
} from "@/lib/supabase/profiles";
import { ensureFreeEntitlement } from "@/lib/entitlements";
import {
  ProfileMediaValidationError,
  removeProfileMedia,
  uploadProfileMedia,
} from "@/lib/supabase/storage";
import type { SignupStepApi } from "../SignupWizardShell";
import type {
  SignupV2Gender,
  SignupV2MainRole,
} from "@/lib/auth/signupWizardState";

const USERNAME_REGEX = /^[a-z0-9_]{3,20}$/;
const USERNAME_DEBOUNCE_MS = 300;

const GENDER_OPTIONS: readonly SignupV2Gender[] = [
  "woman",
  "man",
  "non_binary",
  "prefer_not_to_say",
];

const GENDER_LABEL_KEY: Record<SignupV2Gender, string> = {
  woman: "auth.signupV2.step3.gender.woman",
  man: "auth.signupV2.step3.gender.man",
  non_binary: "auth.signupV2.step3.gender.nonBinary",
  prefer_not_to_say: "auth.signupV2.step3.gender.preferNotToSay",
};

type UsernameStatus =
  | { kind: "idle" }
  | { kind: "checking" }
  | { kind: "available" }
  | { kind: "taken" }
  | { kind: "invalid" }
  | { kind: "reserved" }
  | { kind: "error" };

function reasonToStatus(
  reason: UsernameAvailabilityReason,
  available: boolean,
): UsernameStatus {
  if (available && (reason === "available" || reason === "self")) {
    return { kind: "available" };
  }
  switch (reason) {
    case "taken":
      return { kind: "taken" };
    case "invalid":
    case "empty":
      return { kind: "invalid" };
    case "reserved":
      return { kind: "reserved" };
    default:
      return { kind: "error" };
  }
}

export function SignupStep3Profile({ api }: { api: SignupStepApi }) {
  const { t } = useT();
  const router = useRouter();
  useFinishedSignupRedirect(api.state.email, api.nextPath);

  const [ageBand, setAgeBand] = useState(api.state.ageBand);
  const [mainRole, setMainRole] = useState<SignupV2MainRole | "">(api.state.mainRole);
  const [secondaryRole, setSecondaryRole] = useState<SignupV2MainRole | "">(
    api.state.secondaryRole,
  );
  const [gender, setGender] = useState<SignupV2Gender | "">(api.state.gender);
  const [isPublic, setIsPublic] = useState<boolean>(api.state.isPublic);
  const [avatarFile, setAvatarFile] = useState<File | null>(api.state.avatarFile);
  const [avatarPreview, setAvatarPreview] = useState<string | null>(null);
  const [username, setUsername] = useState(
    api.state.username || api.state.usernameSeed || "",
  );
  const [usernameStatus, setUsernameStatus] = useState<UsernameStatus>({
    kind: "idle",
  });
  const [submitError, setSubmitError] = useState<string | null>(null);
  const [awaitingConfirmation, setAwaitingConfirmation] = useState(false);
  const [deliveryProblem, setDeliveryProblem] = useState<SignupMailRejectCode | null>(
    null,
  );
  const [submitting, setSubmitting] = useState(false);
  const [attempted, setAttempted] = useState(false);
  const usernameSeqRef = useRef(0);

  // If Step 1 / Step 2 was skipped by an inbound link, bounce back to
  // the earliest missing step. `fullName` also lives at Step 2 now.
  useEffect(() => {
    if (!api.state.email) {
      api.goToStep(1);
      return;
    }
    if (!api.state.password || !api.state.fullName.trim()) {
      api.goToStep(2);
    }
    // Intentionally single-shot — a subsequent state change (e.g. user
    // returns from Step 2 with the new password) should not re-run.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  // Object-URL hygiene for the avatar preview blob.
  useEffect(() => {
    if (!avatarFile) {
      setAvatarPreview(null);
      return;
    }
    const url = URL.createObjectURL(avatarFile);
    setAvatarPreview(url);
    return () => {
      try {
        URL.revokeObjectURL(url);
      } catch {
        /* best-effort */
      }
    };
  }, [avatarFile]);

  const normalizedUsername = username.trim().toLowerCase();

  // Debounced username availability check (§11.3). Error state is
  // surfaced only when the RPC reports "taken" — matches the wireframe
  // intent of "silent success".
  useEffect(() => {
    if (!normalizedUsername) {
      setUsernameStatus({ kind: "idle" });
      return;
    }
    if (!USERNAME_REGEX.test(normalizedUsername)) {
      setUsernameStatus({ kind: "invalid" });
      return;
    }
    const seq = ++usernameSeqRef.current;
    setUsernameStatus({ kind: "checking" });
    const handle = setTimeout(async () => {
      const res = await checkUsernameAvailability(normalizedUsername);
      if (seq !== usernameSeqRef.current) return;
      setUsernameStatus(reasonToStatus(res.reason, res.available));
    }, USERNAME_DEBOUNCE_MS);
    return () => clearTimeout(handle);
  }, [normalizedUsername]);

  const persistCurrent = useCallback(() => {
    api.persistDraft({
      ageBand: ageBand || undefined,
      mainRole: (mainRole || undefined) as SignupV2MainRole | undefined,
      secondaryRole:
        (secondaryRole || undefined) as SignupV2MainRole | undefined,
      gender: (gender || undefined) as SignupV2Gender | undefined,
      isPublic,
      username: normalizedUsername || undefined,
    });
  }, [
    api,
    ageBand,
    mainRole,
    secondaryRole,
    gender,
    isPublic,
    normalizedUsername,
  ]);

  const roleOptions = useMemo(
    () => ROLE_KEYS.map((r) => ({ value: r, label: t(`role.${r}`) })),
    [t],
  );

  const secondaryRoleOptions = useMemo(
    () => [
      { value: "", label: t("auth.signupV2.step3.secondaryRolePlaceholder") },
      // Suppress the primary from the secondary list so the "must
      // differ" invariant is expressed structurally rather than as a
      // post-hoc error.
      ...ROLE_KEYS.filter((r) => r !== mainRole).map((r) => ({
        value: r,
        label: t(`role.${r}`),
      })),
    ],
    [t, mainRole],
  );

  const ageOptions = useMemo(
    () => [
      { value: "", label: t("auth.signupV2.step3.ageBandPlaceholder") },
      ...TAXONOMY.ageBandOptions.map((o) => ({
        value: o.value,
        label: t(o.labelKey),
      })),
    ],
    [t],
  );

  const genderOptions = useMemo(
    () => [
      { value: "", label: t("auth.signupV2.step3.gender.placeholder") },
      ...GENDER_OPTIONS.map((g) => ({
        value: g,
        label: t(GENDER_LABEL_KEY[g]),
      })),
    ],
    [t],
  );

  const visibilityOptions = useMemo(
    () => [
      { value: "public", label: t("auth.signupV2.step3.visibility.public") },
      { value: "private", label: t("auth.signupV2.step3.visibility.private") },
    ],
    [t],
  );

  const canSubmit = useMemo(() => {
    if (submitting) return false;
    if (!api.state.fullName.trim()) return false;
    if (!mainRole) return false;
    if (!USERNAME_REGEX.test(normalizedUsername)) return false;
    if (usernameStatus.kind === "taken") return false;
    if (usernameStatus.kind === "reserved") return false;
    if (usernameStatus.kind === "invalid") return false;
    return true;
  }, [
    submitting,
    api.state.fullName,
    mainRole,
    normalizedUsername,
    usernameStatus.kind,
  ]);

  function handleAvatarChange(next: File | null) {
    setAvatarFile(next);
    api.updateState({ avatarFile: next });
  }

  async function handleSubmit(e: FormEvent) {
    e.preventDefault();
    setSubmitError(null);
    setAttempted(true);
    if (!canSubmit) return;
    if (!api.state.email || !api.state.password || !api.state.fullName.trim()) {
      // Should not happen — a defensive guard.
      if (!api.state.email) api.goToStep(1);
      else api.goToStep(2);
      return;
    }
    setSubmitting(true);
    persistCurrent();

    // Step 1: create the account.
    const trimmedName = api.state.fullName.trim();
    const derivedRole: SignupV2MainRole | undefined = mainRole || undefined;
    const rolesToWrite: SignupV2MainRole[] = [];
    if (derivedRole) rolesToWrite.push(derivedRole);
    if (secondaryRole && secondaryRole !== derivedRole) {
      rolesToWrite.push(secondaryRole);
    }
    const { data, error: signUpErr } = await signUpWithPassword(
      api.state.email,
      api.state.password,
      {
        username: normalizedUsername,
        display_name: trimmedName,
        main_role: derivedRole,
        roles: rolesToWrite.length > 0 ? rolesToWrite : undefined,
      },
      api.nextPath ?? null,
    );

    if (signUpErr) {
      setSubmitting(false);
      setSubmitError(signUpErr.message);
      return;
    }

    // Anti-enumeration duplicate: Supabase returns a synthetic user
    // with `identities: []` when the email is already registered.
    const identities = (data?.user as { identities?: unknown } | null)
      ?.identities;
    const isDuplicate =
      !!data?.user && Array.isArray(identities) && identities.length === 0;
    if (isDuplicate) {
      // The account already exists. Signing in must not write a new
      // profile over one that already finished onboarding.
      const { data: loginData, error: loginErr } = await signInWithPassword(
        api.state.email,
        api.state.password,
      );
      if (!loginErr && loginData?.session) {
        const state = await getMyAuthState();
        const unfinished =
          !!state && (state.needs_identity_setup || state.needs_onboarding);
        if (!unfinished) {
          // Finished, or the profile state could not be read. Do not
          // write this form over an account that may already be set up.
          setSubmitting(false);
          api.clearDraft();
          const { to } = routeByAuthState(state, {
            nextPath: api.nextPath,
            sessionPresent: true,
          });
          router.replace(to);
          return;
        }
        await routeAfterAccount(loginData.session.user.id, rolesToWrite);
        return;
      }
      if (isUnconfirmedAuthError(loginErr)) {
        const delivery = await deliverSignupConfirmation(api.state.email, api.nextPath);
        setDeliveryProblem(
          isSignupMailRejectCode(delivery.error?.code) ? delivery.error.code : null,
        );
        setSubmitting(false);
        setAwaitingConfirmation(true);
        return;
      }
      const again = await fetchSignupEmailStep(api.state.email);
      if (again.checked && again.action === "continue") {
        // Invited or otherwise unfinished: keep this account and finish
        // by email instead of telling them they must log in.
        const delivery = await deliverSignupConfirmation(api.state.email, api.nextPath);
        setDeliveryProblem(
          isSignupMailRejectCode(delivery.error?.code) ? delivery.error.code : null,
        );
        setSubmitting(false);
        setAwaitingConfirmation(true);
        return;
      }
      setSubmitting(false);
      if (again.action === "login") {
        api.clearDraft();
        router.replace(loginUrlForFinishedSignup(api.state.email, api.nextPath));
        return;
      }
      api.updateState({ duplicateEmail: api.state.email });
      api.goToStep(1);
      return;
    }

    // Email-confirmation mode: show the "check your email" state.
    if (data?.user && !data?.session) {
      const delivery = await deliverSignupConfirmation(api.state.email, api.nextPath);
      setDeliveryProblem(
        isSignupMailRejectCode(delivery.error?.code) ? delivery.error.code : null,
      );
      setSubmitting(false);
      setAwaitingConfirmation(true);
      return;
    }

    const uid = data?.session?.user?.id;
    if (!uid) {
      setSubmitting(false);
      setSubmitError(t("auth.signupV2.step3.errorGeneric"));
      return;
    }
    await routeAfterAccount(uid, rolesToWrite);
  }

  async function routeAfterAccount(
    userId: string,
    rolesToWrite: SignupV2MainRole[],
  ) {
    try {
      await ensureFreeEntitlement(userId);
    } catch {
      /* best-effort: entitlement seed is idempotent, retry-safe */
    }

    // Do not stamp this form over an account that already finished.
    // A missing auth-state row is treated the same way: the live
    // identity page can still collect a new profile, but we will not
    // guess and overwrite.
    const existing = await getMyAuthState();
    const unfinished =
      !!existing &&
      (existing.needs_identity_setup || existing.needs_onboarding);
    if (!unfinished) {
      setSubmitting(false);
      api.clearDraft();
      const { to } = routeByAuthState(existing, {
        nextPath: api.nextPath,
        sessionPresent: true,
      });
      router.replace(to);
      return;
    }

    // Best-effort avatar upload. A failure at this step should NOT
    // block wizard completion — the user can add an avatar later
    // from Studio → Profile. We only surface a message when
    // uploadProfileMedia raises a structural validation error the
    // user can act on (e.g. wrong mime).
    let avatarPath: string | null = null;
    if (avatarFile) {
      try {
        avatarPath = await uploadProfileMedia(avatarFile, "avatar", userId);
      } catch (err) {
        if (err instanceof ProfileMediaValidationError) {
          setSubmitting(false);
          setSubmitError(err.message);
          return;
        }
        // Any other failure (network, RLS, storage 500) — skip the
        // avatar_url column but continue with profile stamping.
        avatarPath = null;
      }
    }

    const trimmedName = api.state.fullName.trim();
    const savePayload: Record<string, unknown> = {
      username: normalizedUsername,
      display_name: trimmedName,
      full_name: trimmedName,
      tos_accepted_at: "true",
      profile_completed_at: "true",
      is_public: isPublic,
    };
    if (mainRole) savePayload.main_role = mainRole;
    if (rolesToWrite.length > 0) savePayload.roles = rolesToWrite;
    if (ageBand) savePayload.age_band = ageBand;
    if (gender) savePayload.gender = gender;
    if (avatarPath) savePayload.avatar_url = avatarPath;

    const res = await saveProfileUnified({
      basePatch: savePayload,
      detailsPatch: {},
      completeness: null,
    });
    if (!res.ok) {
      setSubmitting(false);
      // Roll back the avatar upload so we don't leave orphan bytes
      // when the RPC rejects the row.
      if (avatarPath) {
        void removeProfileMedia(avatarPath);
      }
      // The most likely cause is the migration not yet being applied.
      // Surface a user-facing message but keep the account (signup
      // succeeded) so the user can still log in.
      setSubmitError(
        res.message?.trim()
          ? `${t("auth.signupV2.step3.errorSave")} (${res.code ?? "RPC"})`
          : t("auth.signupV2.step3.errorGeneric"),
      );
      return;
    }

    // Advance the wizard to Step 4 (optional artwork quick-start).
    // We intentionally do NOT clear the sessionStorage draft yet — Step
    // 4 still reads `mainRole` to choose its default intent. The draft
    // is cleared when Step 4 finishes (submit OR skip).
    setSubmitting(false);
    api.goToStep(4);
  }

  const usernameError =
    usernameStatus.kind === "taken"
      ? t("auth.signupV2.step3.usernameTaken")
      : usernameStatus.kind === "reserved"
      ? t("auth.signupV2.step3.usernameReserved")
      : attempted &&
          (usernameStatus.kind === "invalid" || !normalizedUsername)
        ? t("auth.signupV2.step3.usernameHint")
        : undefined;
  const roleError =
    attempted && !mainRole
      ? t("auth.signupV2.step3.primaryRoleRequired")
      : undefined;

  return (
    <form onSubmit={handleSubmit} className="space-y-6" noValidate>
      <AvatarPickerRow
        file={avatarFile}
        previewUrl={avatarPreview}
        onChange={handleAvatarChange}
        label={t("auth.signupV2.step3.photoLabel")}
        uploadCta={t("auth.signupV2.step3.photoUpload")}
        removeAria={t("auth.signupV2.step3.photoRemove")}
      />

      <div className="grid grid-cols-1 gap-5 sm:grid-cols-2">
        <OvalSelect
          labelStyle="outer"
          label={t("auth.signupV2.step3.gender.label")}
          value={gender}
          onChange={(v) => {
            const next = (v as SignupV2Gender | "") || "";
            setGender(next);
            api.updateState({ gender: next });
            api.persistDraft({
              gender: (next || undefined) as SignupV2Gender | undefined,
            });
          }}
          options={genderOptions}
          placeholder={t("auth.signupV2.step3.gender.placeholder")}
        />

        <OvalSelect
          labelStyle="outer"
          label={t("auth.signupV2.step3.ageBandLabel")}
          value={ageBand}
          onChange={(v) => {
            setAgeBand(v);
            api.updateState({ ageBand: v });
            api.persistDraft({ ageBand: v || undefined });
          }}
          options={ageOptions}
          placeholder={t("auth.signupV2.step3.ageBandPlaceholder")}
        />
      </div>

      <div className="grid grid-cols-1 gap-5 sm:grid-cols-2">
        <OvalSelect
          labelStyle="outer"
          label={t("auth.signupV2.step3.primaryRoleLabel")}
          required
          value={mainRole}
          onChange={(v) => {
            const next = (v as SignupV2MainRole | "") || "";
            setMainRole(next);
            if (next && secondaryRole === next) {
              setSecondaryRole("");
              api.updateState({ mainRole: next, secondaryRole: "" });
              api.persistDraft({
                mainRole: (next || undefined) as SignupV2MainRole | undefined,
                secondaryRole: undefined,
              });
              return;
            }
            api.updateState({ mainRole: next });
            api.persistDraft({
              mainRole: (next || undefined) as SignupV2MainRole | undefined,
            });
          }}
          options={roleOptions}
          placeholder={t("auth.signupV2.step3.mainRolePlaceholder")}
          error={roleError}
        />

        <OvalSelect
          labelStyle="outer"
          label={t("auth.signupV2.step3.secondaryRoleLabel")}
          value={secondaryRole}
          onChange={(v) => {
            const next = (v as SignupV2MainRole | "") || "";
            setSecondaryRole(next);
            api.updateState({ secondaryRole: next });
            api.persistDraft({
              secondaryRole:
                (next || undefined) as SignupV2MainRole | undefined,
            });
          }}
          options={secondaryRoleOptions}
          placeholder={t("auth.signupV2.step3.secondaryRolePlaceholder")}
        />
      </div>

      <PillRadio
        variant="wide"
        labelStyle="outer"
        label={t("auth.signupV2.step3.visibility.label")}
        value={isPublic ? "public" : "private"}
        onChange={(v) => {
          const next = v === "public";
          setIsPublic(next);
          api.updateState({ isPublic: next });
          api.persistDraft({ isPublic: next });
        }}
        options={visibilityOptions}
      />

      <OvalInput
        labelStyle="outer"
        label={t("auth.signupV2.step3.usernameLabel")}
        required
        value={username}
        onChange={(v) => setUsername(v.toLowerCase())}
        onBlur={() => persistCurrent()}
        autoComplete="username"
        autoCapitalize="off"
        autoCorrect="off"
        spellCheck={false}
        leadingAdornment="@"
        hint={usernameError ? undefined : t("auth.signupV2.step3.usernameHint")}
        error={usernameError}
        loading={usernameStatus.kind === "checking"}
      />

      {submitError && (
        <p role="alert" className="text-center text-xs text-red-600">
          {submitError}
        </p>
      )}

      {awaitingConfirmation ? (
        <EmailConfirmWait
          email={api.state.email}
          password={api.state.password}
          nextPath={api.nextPath}
          deliveryProblem={deliveryProblem}
          onChangeEmail={() => {
            setDeliveryProblem(null);
            setAwaitingConfirmation(false);
            api.goToStep(1);
          }}
          onConfirmed={(userId) => {
            const derivedRole: SignupV2MainRole | undefined = mainRole || undefined;
            const rolesToWrite: SignupV2MainRole[] = [];
            if (derivedRole) rolesToWrite.push(derivedRole);
            if (secondaryRole && secondaryRole !== derivedRole) {
              rolesToWrite.push(secondaryRole);
            }
            void routeAfterAccount(userId, rolesToWrite);
          }}
        />
      ) : (
        <PillButton type="submit" variant="primary" fullWidth loading={submitting}>
          {t("auth.signupV2.step3.createCta")}
        </PillButton>
      )}
    </form>
  );
}

// ─────────────────────────────────────────────────────────────────────
// Avatar picker
// ─────────────────────────────────────────────────────────────────────

/** Signup v2 Step 3 avatar chooser. Outer label above a compact row:
 *  "Upload" pill with a download-arrow icon, then a gray circle that
 *  holds the thumbnail (or stays empty). An `×` overlays the circle
 *  once a file is chosen — matching the wireframe's one-row layout. */
function AvatarPickerRow({
  file,
  previewUrl,
  onChange,
  label,
  uploadCta,
  removeAria,
}: {
  file: File | null;
  previewUrl: string | null;
  onChange: (next: File | null) => void;
  label: string;
  uploadCta: string;
  removeAria: string;
}) {
  const inputRef = useRef<HTMLInputElement | null>(null);
  return (
    <div>
      <label className="mb-1.5 block px-1 text-xs font-medium text-zinc-600">
        {label}
      </label>
      <div className="flex items-center gap-3">
        <button
          type="button"
          onClick={() => inputRef.current?.click()}
          className="inline-flex items-center gap-2 rounded-full border border-zinc-300 bg-white px-4 py-2 text-sm text-zinc-700 transition-colors hover:border-zinc-500 hover:text-zinc-900"
        >
          <span>{uploadCta}</span>
          <svg
            aria-hidden
            viewBox="0 0 16 16"
            className="h-3.5 w-3.5 text-zinc-500"
            fill="none"
            stroke="currentColor"
            strokeWidth="1.5"
            strokeLinecap="round"
            strokeLinejoin="round"
          >
            <path d="M8 2.5v8" />
            <path d="M5 8.5 8 11.5 11 8.5" />
            <path d="M3 13.5h10" />
          </svg>
        </button>
        <div className="relative h-10 w-10 shrink-0">
          {file && previewUrl ? (
            // eslint-disable-next-line @next/next/no-img-element
            <img
              src={previewUrl}
              alt=""
              className="h-10 w-10 rounded-full object-cover ring-1 ring-zinc-200"
            />
          ) : (
            <span
              aria-hidden
              className="block h-10 w-10 rounded-full bg-zinc-200"
            />
          )}
          {file ? (
            <button
              type="button"
              onClick={() => onChange(null)}
              aria-label={removeAria}
              className="absolute -right-1 -top-1 inline-flex h-5 w-5 items-center justify-center rounded-full border border-zinc-300 bg-white text-[11px] leading-none text-zinc-500 hover:border-zinc-500 hover:text-zinc-900"
            >
              ×
            </button>
          ) : null}
        </div>
        <input
          ref={inputRef}
          type="file"
          accept="image/jpeg,image/png,image/webp"
          className="hidden"
          onChange={(e) => {
            const next = e.target.files?.[0] ?? null;
            e.target.value = "";
            if (next) onChange(next);
          }}
        />
      </div>
    </div>
  );
}
