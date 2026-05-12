export function Logo({ className = "" }: { className?: string }) {
  return (
    <div className={`flex items-center gap-2 ${className}`}>
      <div className="relative h-8 w-8">
        <div className="absolute inset-0 rounded-xl bg-gradient-warm shadow-soft" />
        <svg
          viewBox="0 0 24 24"
          fill="none"
          className="relative h-8 w-8 text-primary-foreground"
          aria-hidden
        >
          <path
            d="M12 6.5l1.6 3.4 3.7.5-2.7 2.6.7 3.7L12 14.9l-3.3 1.8.7-3.7L6.7 10.4l3.7-.5L12 6.5z"
            fill="currentColor"
          />
        </svg>
      </div>
      <span className="font-display text-xl font-semibold tracking-tight">
        Pixmagic
      </span>
    </div>
  );
}
