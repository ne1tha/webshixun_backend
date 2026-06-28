import 'package:dio/dio.dart';
import '../constants/api_constants.dart';
import '../auth/app_exception.dart';
import '../auth/secure_storage_service.dart';

class DioClient {
  static final Dio instance = create();

  static Dio create({SecureStorageService? storage, String? baseUrl}) {
    final store = storage ?? SecureStorageService();
    final dio = Dio(
      BaseOptions(
        baseUrl: baseUrl ?? ApiConstants.baseUrl,
        connectTimeout: const Duration(seconds: 10),
        receiveTimeout: const Duration(seconds: 30),
        headers: {'Content-Type': 'application/json'},
      ),
    );
    dio.interceptors.addAll([
      _RequestInterceptor(store),
      _ResponseInterceptor(dio, store),
    ]);
    return dio;
  }
}

class _RequestInterceptor extends Interceptor {
  final SecureStorageService _storage;
  _RequestInterceptor(this._storage);

  @override
  Future<void> onRequest(
    RequestOptions options,
    RequestInterceptorHandler handler,
  ) async {
    final token = await _storage.getToken();
    if (token != null) {
      options.headers['Authorization'] = 'Bearer $token';
    }
    handler.next(options);
  }
}

class _ResponseInterceptor extends Interceptor {
  final Dio _dio;
  final SecureStorageService _storage;
  bool _isRefreshing = false;

  _ResponseInterceptor(this._dio, this._storage);

  @override
  Future<void> onError(
    DioException err,
    ErrorInterceptorHandler handler,
  ) async {
    final isRefreshCall =
        err.requestOptions.extra['skipAuthRefresh'] == true;
    if (err.response?.statusCode == 401 && !_isRefreshing && !isRefreshCall) {
      _isRefreshing = true;
      try {
        final refreshToken = await _storage.getRefreshToken();
        if (refreshToken == null) {
          await _storage.clearAll();
          handler.reject(_unauthorized(err));
          return;
        }
        final resp = await _dio.post(
          '/auth/refresh',
          data: {'refresh_token': refreshToken},
          options: Options(extra: {'skipAuthRefresh': true}),
        );
        final newAccess = resp.data['access_token'] as String?;
        final newRefresh = resp.data['refresh_token'] as String?;
        if (newAccess == null) {
          await _storage.clearAll();
          handler.reject(_unauthorized(err));
          return;
        }
        await _storage.saveToken(newAccess);
        if (newRefresh != null) await _storage.saveRefreshToken(newRefresh);
        final retried = await _dio.fetch(
          err.requestOptions..headers['Authorization'] = 'Bearer $newAccess',
        );
        handler.resolve(retried);
        return;
      } catch (_) {
        await _storage.clearAll();
        handler.reject(_unauthorized(err));
        return;
      } finally {
        _isRefreshing = false;
      }
    }
    final status = err.response?.statusCode ?? 0;
    final msg =
        (err.response?.data is Map ? err.response?.data['detail'] : null)
            as String? ??
        err.message ??
        'Unknown error';
    handler.next(
      DioException(
        requestOptions: err.requestOptions,
        error: AppException(status, msg),
        type: err.type,
        response: err.response,
      ),
    );
  }

  DioException _unauthorized(DioException err) => DioException(
        requestOptions: err.requestOptions,
        error: const AppException(401, 'Unauthorized'),
        type: DioExceptionType.badResponse,
        response: err.response,
      );
}
