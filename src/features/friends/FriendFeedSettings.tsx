import { ChevronDown, EyeOff } from "lucide-react";
import type { Athlete } from "../../domain/FriendsService";
import "../../styles/friends-feed-settings.css";

export function FriendFeedSettings({ friends, hidden, onChange }: {
  friends: Athlete[];
  hidden: ReadonlySet<string>;
  onChange: (friend: Athlete, hide: boolean) => void;
}) {
  const count = friends.filter((friend) => hidden.has(friend.id)).length;
  return (
    <details className="friends-feed-settings">
      <summary>
        <EyeOff size={16} aria-hidden="true" />
        <span>Настроить ленту</span>
        {count > 0 && <span className="friends-feed-hidden-count">Скрыто: {count}</span>}
        <ChevronDown className="friends-feed-settings-chevron" size={16} aria-hidden="true" />
      </summary>
      <p>Только для этой ленты на этом устройстве, до выхода из аккаунта. Дружба, статус и история друга не меняются.</p>
      <ul role="list">
        {[...friends].sort((a, b) => a.displayName.localeCompare(b.displayName, "ru")).map((friend) => {
          const isHidden = hidden.has(friend.id);
          return (
            <li key={friend.id}>
              <span>{friend.displayName}</span>
              <button
                type="button"
                className="button secondary"
                aria-label={`Скрывать в ленте: ${friend.displayName}`}
                aria-pressed={isHidden}
                onClick={() => onChange(friend, !isHidden)}
              >
                {isHidden ? "Скрыто" : "Скрыть"}
              </button>
            </li>
          );
        })}
      </ul>
    </details>
  );
}
