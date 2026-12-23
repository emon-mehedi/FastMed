import { UserProfileModel } from "../../models/userProfile.model";
import { HttpError } from "../../utils/httpError";
import type { AuthenticatedUser } from "../../types/auth";

export interface CurrentUserResponse {
  user: {
    id: string;
    email: string | null;
    name: string | null;
    role: AuthenticatedUser["role"];
  };
  profile: {
    userId: string;
    displayName: string | null;
  };
}

export async function getCurrentUser(authUser: AuthenticatedUser): Promise<CurrentUserResponse> {
  const profile = await UserProfileModel.findOne({ userId: authUser.id })
    .select({ userId: 1, displayName: 1, _id: 0 })
    .lean();

  if (!profile) {
    throw new HttpError(401, "Authentication required.");
  }

  return {
    user: {
      id: authUser.id,
      email: authUser.email ?? null,
      name: authUser.name ?? null,
      role: authUser.role,
    },
    profile: {
      userId: profile.userId,
      displayName: profile.displayName ?? null,
    },
  };
}
