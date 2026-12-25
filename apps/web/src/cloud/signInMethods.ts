export const socialProviders = ["GoogleOAuth", "AppleOAuth", "GitHubOAuth"] as const;
export type SocialProvider = (typeof socialProviders)[number];
export type SignInMethod = SocialProvider | "email";

export function isSocialProvider(value: unknown): value is SocialProvider {
  return socialProviders.some((provider) => provider === value);
}

export function signInChoices(preference?: string) {
  const last: SignInMethod | undefined =
    isSocialProvider(preference) || preference === "email" ? preference : undefined;
  return { first: "GoogleOAuth", second: "AppleOAuth", more: "GitHubOAuth", last } as const;
}
