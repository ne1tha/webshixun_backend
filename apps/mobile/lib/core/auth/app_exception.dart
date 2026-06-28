class AppException implements Exception {
  final int code;
  final String message;

  const AppException(this.code, this.message);

  @override
  String toString() => 'AppException($code): $message';
}
