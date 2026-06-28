class ApiConstants {
  static const String baseUrl = 'http://localhost:18080';
  static const String internalApiKey = 'sprint0-internal-2026';

  // Per-service base URLs (gateway-prefixed for Kong-routed services)
  static const String lmsBaseUrl = 'http://localhost:18080/api/v1';
  static const String communityBaseUrl = 'http://localhost:18080/api/v1';
  static const String lightragBaseUrl = 'http://localhost:18080/api/v1';
  static const String aiTutorBaseUrl = 'http://localhost:18080/api/v1';
  // pyKT has no Kong route; call service directly
  static const String pyktBaseUrl = 'http://localhost:8021/api/v1';
}
