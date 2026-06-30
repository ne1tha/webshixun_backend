import { Suspense } from "react";
import LoginForm from "./LoginForm";

export default function LoginPage() {
  return (
    <section>
      <h1 className="mb-6 text-xl font-semibold text-gray-800">登录</h1>
      <Suspense>
        <LoginForm />
      </Suspense>
      <p className="mt-4 text-center text-sm text-gray-500">
        还没有账号？{" "}
        <a href="/auth/register" className="text-orange-600 hover:underline">
          立即注册
        </a>
      </p>
    </section>
  );
}

