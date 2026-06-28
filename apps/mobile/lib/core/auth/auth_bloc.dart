import 'package:bloc/bloc.dart';
import 'package:equatable/equatable.dart';
import 'secure_storage_service.dart';

// Events
abstract class AuthEvent extends Equatable {
  const AuthEvent();
  @override
  List<Object?> get props => [];
}

class AuthCheckRequested extends AuthEvent {
  const AuthCheckRequested();
}

class AuthLoginRequested extends AuthEvent {
  final String accessToken;
  final String refreshToken;
  const AuthLoginRequested(this.accessToken, this.refreshToken);
  @override
  List<Object?> get props => [accessToken, refreshToken];
}

class AuthLogoutRequested extends AuthEvent {
  const AuthLogoutRequested();
}

// States
abstract class AuthState extends Equatable {
  const AuthState();
  @override
  List<Object?> get props => [];
}

class AuthInitial extends AuthState {
  const AuthInitial();
}

class AuthLoading extends AuthState {
  const AuthLoading();
}

class AuthAuthenticated extends AuthState {
  final String accessToken;
  const AuthAuthenticated(this.accessToken);
  @override
  List<Object?> get props => [accessToken];
}

class AuthUnauthenticated extends AuthState {
  const AuthUnauthenticated();
}

// BLoC
class AuthBloc extends Bloc<AuthEvent, AuthState> {
  final SecureStorageService _storage;

  AuthBloc({SecureStorageService? storage})
      : _storage = storage ?? SecureStorageService(),
        super(const AuthInitial()) {
    on<AuthCheckRequested>(_onCheckAuth);
    on<AuthLoginRequested>(_onLogin);
    on<AuthLogoutRequested>(_onLogout);
  }

  Future<void> _onCheckAuth(
    AuthCheckRequested event,
    Emitter<AuthState> emit,
  ) async {
    emit(const AuthLoading());
    final token = await _storage.getToken();
    if (token != null) {
      emit(AuthAuthenticated(token));
    } else {
      emit(const AuthUnauthenticated());
    }
  }

  Future<void> _onLogin(
    AuthLoginRequested event,
    Emitter<AuthState> emit,
  ) async {
    emit(const AuthLoading());
    await _storage.saveToken(event.accessToken);
    await _storage.saveRefreshToken(event.refreshToken);
    emit(AuthAuthenticated(event.accessToken));
  }

  Future<void> _onLogout(
    AuthLogoutRequested event,
    Emitter<AuthState> emit,
  ) async {
    await _storage.clearAll();
    emit(const AuthUnauthenticated());
  }
}
