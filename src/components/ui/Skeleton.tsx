import React from 'react';

interface SkeletonProps {
  className?: string;
}

export const Skeleton: React.FC<SkeletonProps> = ({ className = '' }) => {
  return (
    <div
      aria-hidden="true"
      className={`vybe-shimmer relative overflow-hidden rounded-2xl bg-[#1677FF]/[0.08] dark:bg-[#72D5FF]/[0.08] ${className}`}
    />
  );
};

export const FeedCardSkeleton: React.FC = () => {
  return (
    <div className="vybe-glass rounded-3xl p-5 space-y-4">
      <div className="flex items-center gap-3">
        <Skeleton className="h-11 w-11 rounded-full shrink-0" />
        <div className="flex-1 space-y-2">
          <Skeleton className="h-3.5 w-32 rounded-lg" />
          <Skeleton className="h-3 w-20 rounded-lg" />
        </div>
      </div>
      <Skeleton className="aspect-[4/3] w-full rounded-2xl" />
      <div className="space-y-2 pt-1">
        <Skeleton className="h-3.5 w-3/4 rounded-lg" />
        <Skeleton className="h-3 w-1/2 rounded-lg" />
      </div>
    </div>
  );
};
