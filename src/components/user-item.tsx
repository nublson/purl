import { nameInitial } from "@/lib/name-initial";
import { Avatar, AvatarFallback, AvatarImage } from "./ui/avatar";
import {
  Item,
  ItemContent,
  ItemDescription,
  ItemMedia,
  ItemTitle,
} from "./ui/item";

interface UserItemProps {
  user: {
    name: string;
    /** Shown as `@username` under the name. */
    username: string;
    image?: string;
  };
}

/** Account header in the user menu. Display only. */
export function UserItem({ user }: UserItemProps) {
  const handle = user.username && `@${user.username}`;
  return (
    <Item size="xs" className="w-full p-2">
      <ItemMedia className="group-has-data-[slot=item-description]/item:self-center">
        <Avatar className="size-7">
          <AvatarImage src={user.image ?? ""} alt="" />
          <AvatarFallback>{nameInitial(user.name, user.username)}</AvatarFallback>
        </Avatar>
      </ItemMedia>
      <ItemContent className="gap-0">
        <ItemTitle>{user?.name}</ItemTitle>
        <ItemDescription
          className="line-clamp-1 wrap-anywhere"
          title={handle}
        >
          {handle}
        </ItemDescription>
      </ItemContent>
    </Item>
  );
}
