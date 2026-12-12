import { AudioLines } from "lucide-react";
import { Navigate, useLocation } from "react-router-dom";
import { useAuth } from "../context/AuthContext";
import { Card } from "./ui/card";
import { Skeleton } from "./ui/skeleton";

export default function ProtectedRoute({ children }) {
  const { isAuthenticated, authLoading } = useAuth();
  const location = useLocation();

  if (authLoading) {
    return (
      <div className="studio-mesh-bg flex min-h-screen items-center justify-center bg-slate-50 px-4 dark:bg-[#070b14]">
        <Card className="w-full max-w-sm space-y-4 p-6">
          <div className="flex items-center gap-3">
            <div className="bg-brand-gradient flex h-10 w-10 items-center justify-center rounded-xl text-white">
              <AudioLines className="h-5 w-5 animate-pulse" />
            </div>
            <div className="flex-1 space-y-2">
              <Skeleton className="h-4 w-32" />
              <Skeleton className="h-3 w-24" />
            </div>
          </div>
          <Skeleton className="h-24 w-full" />
          <p className="text-center text-xs font-medium text-slate-500 dark:text-slate-400">
            Restoring your ClearSpeak session...
          </p>
        </Card>
      </div>
    );
  }

  if (!isAuthenticated) {
    return <Navigate to="/login" replace state={{ from: location }} />;
  }

  return children;
}
