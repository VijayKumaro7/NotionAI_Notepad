export const ENV = {
  port: process.env.PORT ?? "",
  nodeEnv: process.env.NODE_ENV ?? "",
  // Read by Node itself, not by us; kept so startupChecks can say what they do to
  // every outbound HTTPS request.
  nodeTlsRejectUnauthorized: process.env.NODE_TLS_REJECT_UNAUTHORIZED ?? "",
  nodeExtraCaCerts: process.env.NODE_EXTRA_CA_CERTS ?? "",
  awsCaBundle: process.env.AWS_CA_BUNDLE ?? "",
  proxyHops: process.env.TRUSTED_PROXY_HOPS ?? "",
  webConcurrency: process.env.WEB_CONCURRENCY ?? "",
  nodeAppInstance: process.env.NODE_APP_INSTANCE ?? "",
  // Read by axios and, with NODE_USE_ENV_PROXY=1, fetch; reported by
  // startupChecks.
  httpProxy: process.env.http_proxy || process.env.HTTP_PROXY || "",
  httpsProxy: process.env.https_proxy || process.env.HTTPS_PROXY || "",
  nodeUseEnvProxy: process.env.NODE_USE_ENV_PROXY ?? "",
  // axios only: Node's fetch ignores it even with NODE_USE_ENV_PROXY=1.
  allProxy: process.env.all_proxy || process.env.ALL_PROXY || "",
  // Both stacks read it; axios takes the lower-case name first. Which wins in
  // Node's fetch when both are set was not tested.
  noProxy: process.env.no_proxy || process.env.NO_PROXY || "",
  demoLimitSalt: process.env.DEMO_LIMIT_SALT ?? "",
  // Shared with the Python chat service; see server/chatStoreRoute.ts.
  chatServiceSecret: process.env.CHAT_SERVICE_SECRET ?? "",
  appId: process.env.VITE_APP_ID ?? "",
  cookieSecret: process.env.JWT_SECRET ?? "",
  // The secret JWT_SECRET replaced, still accepted for reading. See signingSecrets.ts.
  cookieSecretPrevious: process.env.JWT_SECRET_PREVIOUS ?? "",
  databaseUrl: process.env.DATABASE_URL ?? "",
  oAuthServerUrl: process.env.OAUTH_SERVER_URL ?? "",
  // Read by the client at build time, never by the server; kept so startupChecks
  // can judge it where the build and the runtime share an environment.
  oauthPortalUrl: process.env.VITE_OAUTH_PORTAL_URL ?? "",
  ownerOpenId: process.env.OWNER_OPEN_ID ?? "",
  isProduction: process.env.NODE_ENV === "production",
  forgeApiUrl: process.env.BUILT_IN_FORGE_API_URL ?? "",
  forgeApiKey: process.env.BUILT_IN_FORGE_API_KEY ?? "",
  // Model overrides for another provider.
  viteVariableNames: Object.keys(process.env).filter(name =>
    name.startsWith("VITE_")
  ),
  forgeModel: process.env.BUILT_IN_FORGE_MODEL ?? "",
  forgeTranscriptionModel: process.env.BUILT_IN_FORGE_TRANSCRIPTION_MODEL ?? "",
  // Cloud backup. Unset means the feature reports itself unavailable rather
  // than failing at the point of use.
  s3Bucket: process.env.S3_BUCKET ?? "",
  s3Region: process.env.S3_REGION ?? "",
  // Optional: MinIO, Cloudflare R2, or any other S3-compatible endpoint.
  s3Endpoint: process.env.S3_ENDPOINT ?? "",
  // Nothing reads these: the SDK takes credentials from AWS_ACCESS_KEY_ID and
  // AWS_SECRET_ACCESS_KEY. They are here only so startup can say so.
  s3AccessKeyId: process.env.S3_ACCESS_KEY_ID ?? "",
  s3SecretAccessKey: process.env.S3_SECRET_ACCESS_KEY ?? "",
  // The names the SDK does read. Held here only so startup can check them; the
  // client in storage.ts is still built without credentials.
  awsAccessKeyId: process.env.AWS_ACCESS_KEY_ID ?? "",
  awsSecretAccessKey: process.env.AWS_SECRET_ACCESS_KEY ?? "",
  awsSessionToken: process.env.AWS_SESSION_TOKEN ?? "",
  // Not read by the backup client, which is built with an explicit region; kept
  // so startupChecks can say so when it is set to something the client ignores.
  awsRegion: process.env.AWS_REGION ?? "",
  awsDefaultRegion: process.env.AWS_DEFAULT_REGION ?? "",
  // Read by the AWS SDK's credential chain, not by us; kept so startupChecks can
  // say what it does to the key pair above.
  awsProfile: process.env.AWS_PROFILE ?? "",
  awsUseFipsEndpoint: process.env.AWS_USE_FIPS_ENDPOINT ?? "",
  awsUseDualstackEndpoint: process.env.AWS_USE_DUALSTACK_ENDPOINT ?? "",
  awsS3UsEast1RegionalEndpoint:
    process.env.AWS_S3_US_EAST_1_REGIONAL_ENDPOINT ?? "",
  awsEndpointUrl: process.env.AWS_ENDPOINT_URL ?? "",
  awsEndpointUrlS3: process.env.AWS_ENDPOINT_URL_S3 ?? "",
  awsIgnoreEndpointUrls: process.env.AWS_IGNORE_CONFIGURED_ENDPOINT_URLS ?? "",
  awsRequestChecksumCalculation:
    process.env.AWS_REQUEST_CHECKSUM_CALCULATION ?? "",
  awsResponseChecksumValidation:
    process.env.AWS_RESPONSE_CHECKSUM_VALIDATION ?? "",
  awsMaxAttempts: process.env.AWS_MAX_ATTEMPTS ?? "",
  awsRetryMode: process.env.AWS_RETRY_MODE ?? "",
  // Left undefined when unset, unlike its neighbours: the SDK throws on an empty
  // value but not on an absent one, so startupChecks must tell them apart.
  awsDefaultsMode: process.env.AWS_DEFAULTS_MODE,
  awsEc2MetadataDisabled: process.env.AWS_EC2_METADATA_DISABLED ?? "",
  awsConfigFile: process.env.AWS_CONFIG_FILE ?? "",
  awsCredentialsFile: process.env.AWS_SHARED_CREDENTIALS_FILE ?? "",
  awsWebIdentityTokenFile: process.env.AWS_WEB_IDENTITY_TOKEN_FILE ?? "",
  awsRoleArn: process.env.AWS_ROLE_ARN ?? "",
  // Either one stops the SDK asking the instance metadata service at all, so
  // it is read the way the SDK reads it: truthiness, relative first.
  awsContainerCredentialsUri:
    process.env.AWS_CONTAINER_CREDENTIALS_RELATIVE_URI ||
    process.env.AWS_CONTAINER_CREDENTIALS_FULL_URI ||
    "",
  awsContainerCredentialsRelativeUri:
    process.env.AWS_CONTAINER_CREDENTIALS_RELATIVE_URI ?? "",
  awsContainerCredentialsFullUri:
    process.env.AWS_CONTAINER_CREDENTIALS_FULL_URI ?? "",
  awsContainerAuthorizationTokenFile:
    process.env.AWS_CONTAINER_AUTHORIZATION_TOKEN_FILE ?? "",

  // Unset disables email.
  emailApiUrl: process.env.EMAIL_API_URL ?? "",
  emailApiKey: process.env.EMAIL_API_KEY ?? "",
  emailFrom: process.env.EMAIL_FROM ?? "",

  /**
   * The site key is public, served at runtime; the secret stays on the
   * server.
   */
  recaptchaSiteKey: process.env.RECAPTCHA_SITE_KEY ?? "",
  recaptchaSecretKey: process.env.RECAPTCHA_SECRET_KEY ?? "",

  // Google sign-in. The secret is server-side only and must never be given a
  // VITE_ prefix — see client/src/lib/clientSecrets.test.ts for the guard.
  googleClientId: process.env.GOOGLE_CLIENT_ID ?? "",
  googleClientSecret: process.env.GOOGLE_CLIENT_SECRET ?? "",

  /**
   * The public origin, for OAuth redirects and email links. Never derive it
   * from Host, which the caller controls. RENDER_EXTERNAL_URL is the
   * fallback.
   */
  publicOrigin:
    process.env.PUBLIC_ORIGIN ?? process.env.RENDER_EXTERNAL_URL ?? "",
  /** Which variable `publicOrigin` was read from, so a warning can name it. */
  publicOriginVar: (process.env.PUBLIC_ORIGIN === undefined &&
  process.env.RENDER_EXTERNAL_URL !== undefined
    ? "RENDER_EXTERNAL_URL"
    : "PUBLIC_ORIGIN") as "PUBLIC_ORIGIN" | "RENDER_EXTERNAL_URL",
};
