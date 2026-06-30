import RegisterForm from "./RegisterForm";

export default function RegisterPage() {
  return (
    <section>
      <h1 className="mb-6 text-xl font-semibold text-gray-800">注册账号</h1>
      <RegisterForm />
      <p className="mt-4 text-center text-sm text-gray-500">
        已有账号？{" "}
        <a href="/auth/login" className="text-orange-600 hover:underline">
          直接登录
        </a>
      </p>
    </section>
  );
}
