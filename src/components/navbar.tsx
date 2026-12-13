"use client";

import { ReactNode } from "react";
import Image from "next/image";
import Link from "next/link";
import "../../node_modules/flag-icons/css/flag-icons.min.css";
import Languages from "./languages";
import { useTranslations } from "next-intl";
import { useLocale } from "next-intl";
import { logout } from "@/actions/auth";
import { useUserContext } from "@/context/UserContext";
import { useRouter } from "next/navigation";

interface NavbarProps {
  children?: ReactNode;
}

const Navbar = ({ children }: NavbarProps) => {
  const t = useTranslations("Logout");
  const locale = useLocale();
  const account = useUserContext();
  const router = useRouter();

  async function handleLogout() {
    account.setUser(null);
    try {
      await logout();
    } catch (error) {
      // The cookie may still be set: say so instead of failing silently
      console.error("Error logging out:", error);
      alert(t("logoutfailed"));
      return;
    }
    router.push("/");
  }

  return (
    <nav className="p-3 bg-blue-500 flex flex-row justify-between mb-5">
      <div className="lg:hidden flex justify-center grow max-w-[150px]">
        <Image
          className="w-full h-auto object-cover object-center"
          priority
          src="/pictures/HFMlogoonly.png"
          width={500}
          height={500}
          alt="Helsingin Miekkailijat ry logo"
        />
      </div>
      <div className="max-lg:hidden flex justify-center grow max-w-md">
        <Image
          className="w-full"
          priority
          src="/pictures/HFMlogowhite.png"
          width={500}
          height={500}
          alt="Helsingin Miekkailijat ry logo"
        />
      </div>
      <div className=" flex flex-col my-auto">
        <Languages />
        <div className="flex flex-col sm:flex-row pt-5 sm:pt-0">
          {children}
          {account.user ? (
            <button
              type="button"
              onClick={() => void handleLogout()}
              className="bg-blue-500 hover:bg-blue-700 text-white text-sm font-bold py-2 px-4 border-2 w-full md:w-36 border-white rounded-full m-1 relative justify-center"
            >
              {t("logout")}
            </button>
          ) : (
            <Link
              href={`/${locale}`}
              className="bg-blue-500 hover:bg-blue-700 text-white text-sm font-bold py-2 px-4 border-2 w-full md:w-36 border-white rounded-full m-1 flex justify-center items-center"
            >
              {t("login")}
            </Link>
          )}
        </div>
      </div>
    </nav>
  );
};

export default Navbar;
