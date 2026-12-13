import React from "react";
import familyLogo from "@/assets/famnet-logo.jpg";

export default function AuthLayout({ icon: Icon, title, subtitle, footer, children, backgroundImage }) {
  return (
    <div className={`auth-page ${backgroundImage ? "min-h-screen grid bg-[#faf8f2] lg:grid-cols-[1.05fr_.95fr]" : "min-h-screen flex items-center justify-center bg-[#faf8f2] px-4 py-8"}`}>
      {backgroundImage && (
        <aside className="auth-photo-reveal relative flex min-h-[300px] items-end overflow-hidden bg-cover bg-center px-7 py-8 sm:px-12 sm:py-12 lg:min-h-screen lg:items-center lg:px-16" style={{ backgroundImage: `url(${backgroundImage})` }}>
          <div className="absolute inset-0 bg-gradient-to-t from-[#1d241b]/90 via-[#342b1d]/35 to-[#211b17]/10 lg:bg-gradient-to-r lg:from-[#211c17]/75 lg:via-[#32281c]/40 lg:to-transparent" />
          <span className="auth-float-heart auth-heart-one" aria-hidden="true">♥</span>
          <span className="auth-float-heart auth-heart-two" aria-hidden="true">✦</span>
          <span className="auth-float-heart auth-heart-three" aria-hidden="true">♥</span>
          <div className="relative z-10 max-w-xl text-white">
            <div className="auth-stagger auth-delay-1 mb-7 inline-flex items-center gap-3 rounded-full border border-white/35 bg-white/15 px-3 py-2 backdrop-blur-md">
              <img src={familyLogo} alt="" className="h-10 w-10 rounded-full bg-white object-cover" />
              <span className="pr-2 text-sm font-semibold tracking-wide">FamNest</span>
            </div>
            <p className="auth-stagger auth-delay-2 mb-3 text-xs font-semibold uppercase tracking-[0.24em] text-amber-100">A little more together</p>
            <h2 className="auth-stagger auth-delay-3 max-w-lg text-3xl font-bold leading-tight sm:text-4xl lg:text-5xl">Home is made of the moments we share.</h2>
            <p className="auth-stagger auth-delay-4 mt-4 max-w-md text-sm leading-6 text-white/85 sm:text-base">Keep your family close to the plans, little needs, and everyday moments that make a home.</p>
          </div>
        </aside>
      )}
      <main className={`auth-content-reveal flex items-center justify-center px-4 py-8 sm:px-8 ${backgroundImage ? "lg:min-h-screen" : "w-full"}`}>
        <div className="w-full max-w-md">
          {!backgroundImage && <div className="mb-7 flex justify-center"><div className="inline-flex items-center gap-3 rounded-full border border-amber-100 bg-white px-4 py-2 shadow-sm"><img src={familyLogo} alt="FamNest family logo" className="h-10 w-10 rounded-full object-cover" /><span className="font-semibold tracking-wide text-stone-800">FamNest</span></div></div>}
          <div className="mb-7 text-center">
            {Icon && <div className="auth-icon-float mb-4 inline-flex h-12 w-12 items-center justify-center rounded-2xl bg-emerald-700 shadow-lg shadow-emerald-900/15"><Icon className="h-6 w-6 text-white" aria-hidden="true" /></div>}
            <h1 className="text-3xl font-bold tracking-tight text-stone-900">{title}</h1>
            {subtitle && <p className="mt-2 text-stone-500">{subtitle}</p>}
          </div>
          <div className="auth-card-motion rounded-3xl border border-amber-100/80 bg-white p-6 shadow-[0_24px_70px_-35px_rgba(73,55,28,0.35)] sm:p-8">
            {children}
          </div>
          {footer && <p className="mt-6 text-center text-sm text-stone-500">{footer}</p>}
          <p className="mt-8 text-center text-xs text-stone-400">Made for the people who make a place feel like home <span aria-hidden="true">♥</span></p>
        </div>
      </main>
    </div>
  );
}
