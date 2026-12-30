import { useMutation } from "@tanstack/react-query";
import { appendOperations, invalidateAfterMutation } from "../storage/mutation.log";

interface Favorite {
    itemIds: number[];
    value: boolean;
}

export const useSetFavorite = () => {
    return useMutation({
        mutationFn: async ({ itemIds, value }: Favorite) => {
            appendOperations(itemIds.map(itemId => ({ op: 'item.favorite' as const, itemId, value })));
        },
        onSuccess: invalidateAfterMutation
    });
}
