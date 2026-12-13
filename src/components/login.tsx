"use client";
import { useTranslations } from "next-intl";
import { FormEvent, useEffect, useState } from "react";
import { getSession, removeAuthCookie, userLogin } from "@/actions/auth";
import { useRouter } from "next/navigation";
import { useUserContext } from "@/context/UserContext";
import Button from "./Button";

export default function Login() {
  const account = useUserContext();
  const [loading, setLoading] = useState(false);
  const t = useTranslations("Login");
  const router = useRouter();

  useEffect(() => {
    async function checkSession() {
      const session = await getSession();
      if (session.success) {
        router.push("/select");
        return;
      }
      await removeAuthCookie();
    }
    checkSession().catch((error) => {
      console.error("Error checking session:", error);
    });
  }, [router]);

  const submitForm = async (event: FormEvent<HTMLFormElement>) => {
    setLoading(true);
    event.preventDefault();
    const formData = new FormData(event.currentTarget);
    const name = formData.get("name")?.toString().trim();
    const password = formData.get("password")?.toString().trim();
    if (!name || !password) {
      alert(t("userorpasswordempty"));
      setLoading(false);
      return;
    }

    let status: Awaited<ReturnType<typeof userLogin>>;
    try {
      status = await userLogin(name, password);
    } catch (error) {
      // Network failure, or a stale action id after a deploy
      console.error("Error signing in:", error);
      setLoading(false);
      alert(t("loginfailed"));
      return;
    }

    if (!status.success) {
      console.log("Error: " + status.error);
      setLoading(false);
      alert(t("wronguserorpassword"));
      return;
    }

    account.setUser(status.value);
    router.push("/select");
  };

  return (
    <form className="space-y-6" onSubmit={(e) => void submitForm(e)}>
      <div>
        <label
          htmlFor="name"
          className="block text-sm font-medium leading-6 text-gray-900"
        >
          {t("name")}
        </label>
        <div className="mt-2">
          <input
            id="name"
            name="name"
            type="text"
            required
            className="block w-full rounded-md border-0 py-1.5 px-3 text-gray-900 shadow-xs ring-1 ring-inset ring-gray-300 placeholder:text-gray-400 focus:ring-2 focus:ring-inset focus:ring-blue-500 sm:text-sm sm:leading-6"
            autoFocus
          />
        </div>
      </div>
      <div>
        <div className="flex items-center justify-between">
          <label
            htmlFor="password"
            className="block text-sm font-medium leading-6 text-gray-900"
          >
            {t("password")}
          </label>
        </div>
        <div className="mt-2">
          <input
            id="password"
            name="password"
            type="password"
            required
            className="block w-full rounded-md border-0 py-1.5 px-3 text-gray-900 shadow-xs ring-1 ring-inset ring-gray-300 placeholder:text-gray-400 focus:ring-2 focus:ring-inset focus:ring-blue-500 sm:text-sm sm:leading-6"
          />
        </div>
      </div>
      <div>
        <Button disabled={loading} type="submit" variant="primary" fullWidth>
          {t("submit")}
        </Button>
      </div>
    </form>
  );
}
