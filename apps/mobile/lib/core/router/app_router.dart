import 'package:flutter/material.dart';
import 'package:go_router/go_router.dart';
import '../auth/auth_bloc.dart';
import '../../pages/pages.dart';

GoRouter createAppRouter(AuthBloc authBloc) => GoRouter(
  initialLocation: '/',
  redirect: (context, state) {
    final authState = authBloc.state;
    final isLoginRoute = state.matchedLocation == '/login';
    if (authState is AuthUnauthenticated || authState is AuthInitial) {
      return isLoginRoute ? null : '/login';
    }
    if (authState is AuthAuthenticated && isLoginRoute) {
      return '/dashboard';
    }
    return null;
  },
  refreshListenable: _AuthStateListenable(authBloc),
  routes: [
    GoRoute(path: '/', builder: (_, _) => const SplashPage()),
    GoRoute(path: '/login', builder: (_, _) => const LoginPage()),
    GoRoute(path: '/dashboard', builder: (_, _) => const DashboardPage()),
    GoRoute(path: '/courses', builder: (_, _) => const CoursesPage()),
    GoRoute(
      path: '/courses/:id',
      builder: (_, state) =>
          CourseDetailPage(id: state.pathParameters['id']!),
    ),
    GoRoute(
      path: '/tasks/:id',
      builder: (_, state) =>
          TaskDetailPage(id: state.pathParameters['id']!),
    ),
    GoRoute(path: '/community', builder: (_, _) => const CommunityPage()),
    GoRoute(
      path: '/knowledge-graph',
      builder: (_, _) => const KnowledgeGraphPage(),
    ),
    GoRoute(path: '/ai-tutor', builder: (_, _) => const AiTutorPage()),
  ],
);

/// Bridges AuthBloc state changes to GoRouter's refreshListenable.
class _AuthStateListenable extends ChangeNotifier {
  final AuthBloc _authBloc;

  _AuthStateListenable(this._authBloc) {
    _authBloc.stream.listen((_) => notifyListeners());
  }
}
