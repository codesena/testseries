"use client";

import { useEffect, useRef, useState, type CSSProperties, type ReactNode } from "react";

type AutoHideStickyHeaderProps = {
    children: ReactNode;
    className?: string;
    style?: CSSProperties;
};

/**
 * Sticky topbar that hides smoothly when scrolling down on mobile viewports (< 768px)
 * so more content/questions fit on screen, and slides back in as soon as the user scrolls up
 * or reaches the top. Always stays visible on tablet/desktop (>= 768px) and in print/PDF.
 */
export function AutoHideStickyHeader({
    children,
    className = "",
    style,
}: AutoHideStickyHeaderProps) {
    const [hiddenOnMobile, setHiddenOnMobile] = useState(false);
    const lastScrollYRef = useRef(0);
    const tickingRef = useRef(false);

    useEffect(() => {
        lastScrollYRef.current = Math.max(0, window.scrollY);

        const updateVisibility = () => {
            tickingRef.current = false;

            if (window.innerWidth >= 768) {
                setHiddenOnMobile(false);
                lastScrollYRef.current = Math.max(0, window.scrollY);
                return;
            }

            const currentY = Math.max(0, window.scrollY);
            const maxScrollY = Math.max(0, document.documentElement.scrollHeight - window.innerHeight);

            // Always show near the very top.
            if (currentY <= 36) {
                setHiddenOnMobile(false);
                lastScrollYRef.current = currentY;
                return;
            }

            // Ignore rubber-band bounce at the very bottom on iOS/Android.
            if (maxScrollY > 0 && currentY >= maxScrollY - 8) {
                lastScrollYRef.current = currentY;
                return;
            }

            const delta = currentY - lastScrollYRef.current;

            if (delta > 10 && currentY > 64) {
                setHiddenOnMobile(true);
                lastScrollYRef.current = currentY;
            } else if (delta < -6) {
                setHiddenOnMobile(false);
                lastScrollYRef.current = currentY;
            }
        };

        const onScroll = () => {
            if (tickingRef.current) return;
            tickingRef.current = true;
            window.requestAnimationFrame(updateVisibility);
        };

        const onResize = () => {
            if (window.innerWidth >= 768) {
                setHiddenOnMobile(false);
            }
        };

        window.addEventListener("scroll", onScroll, { passive: true });
        window.addEventListener("resize", onResize, { passive: true });

        return () => {
            window.removeEventListener("scroll", onScroll);
            window.removeEventListener("resize", onResize);
        };
    }, []);

    return (
        <header
            onFocusCapture={() => setHiddenOnMobile(false)}
            className={`sticky top-0 z-50 border-b backdrop-blur-md transition-transform duration-200 ease-out will-change-transform md:translate-y-0 print:transform-none ${
                hiddenOnMobile
                    ? "-translate-y-full pointer-events-none md:pointer-events-auto"
                    : "translate-y-0"
            } ${className}`.trim()}
            style={style}
        >
            {children}
        </header>
    );
}
