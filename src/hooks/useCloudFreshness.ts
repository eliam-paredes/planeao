import { useEffect, useLayoutEffect, useRef, useState } from 'react';
import { getLocalPayload, setLocalPayload } from '../context/LocalSave';
import { getOnlinePayload, saveToOnline } from '../context/OnlineSave';
import { auth } from '../firebase';

export type CloudStatus = 'idle' | 'checking' | 'cloud_updated';

interface Options<T extends { id: string }> {
    storageKey: string;
    itemId: string | null;
    /** Timestamp of the item's content, used to decide which copy is newer. */
    getItemTime: (item: T) => number;
    /** Reload the context from localStorage after the cloud copy was written to it. */
    reload: () => void;
    /** Called with a new version number so the editor re-mounts with the cloud data. */
    onCloudLoaded: (version: number) => void;
}

/**
 * When an item (whiteboard, note) is opened, make sure the newest copy is loaded:
 * pull the cloud copy if it is newer, otherwise push the local one.
 */
export function useCloudFreshness<T extends { id: string }>({
    storageKey,
    itemId,
    getItemTime,
    reload,
    onCloudLoaded
}: Options<T>): CloudStatus {
    const [status, setStatus] = useState<CloudStatus>('idle');
    const callbacks = useRef({ getItemTime, reload, onCloudLoaded });
    useLayoutEffect(() => {
        callbacks.current = { getItemTime, reload, onCloudLoaded };
    });

    useEffect(() => {
        if (!itemId) return;
        let isMounted = true;
        let resetTimer: ReturnType<typeof setTimeout> | undefined;

        const check = async () => {
            if (!auth.currentUser) return;
            setStatus('checking');

            try {
                const onlinePayload = await getOnlinePayload<T[]>(storageKey);
                const localPayload = getLocalPayload<T[]>(storageKey);
                if (!isMounted) return;

                const { getItemTime: itemTime } = callbacks.current;
                const onlineTime = onlinePayload?._lastModified || 0;
                const localTime = localPayload?._lastModified || 0;

                const onlineItems = Array.isArray(onlinePayload?._data) ? onlinePayload._data : [];
                const onlineItem = onlineItems.find(i => i.id === itemId);
                const onlineItemTime = onlineItem ? itemTime(onlineItem) : 0;

                const localItems = Array.isArray(localPayload?._data) ? localPayload._data : [];
                const localItem = localItems.find(i => i.id === itemId);
                const localItemTime = localItem ? itemTime(localItem) : 0;

                const isCloudNewer = Boolean(
                    onlinePayload && (!localPayload || onlineTime > localTime || onlineItemTime > localItemTime)
                );

                if (isCloudNewer && onlinePayload) {
                    setLocalPayload(storageKey, onlinePayload);
                    callbacks.current.reload();
                    callbacks.current.onCloudLoaded(onlineItemTime || onlineTime || Date.now());
                    setStatus('cloud_updated');
                    resetTimer = setTimeout(() => {
                        if (isMounted) setStatus('idle');
                    }, 3000);
                } else {
                    if (localPayload && (!onlinePayload || localTime > onlineTime)) {
                        await saveToOnline(storageKey, localPayload);
                    }
                    if (isMounted) setStatus('idle');
                }
            } catch (err) {
                console.error('Error checking cloud version:', err);
                if (isMounted) setStatus('idle');
            }
        };

        check();

        return () => {
            isMounted = false;
            if (resetTimer) clearTimeout(resetTimer);
        };
    }, [storageKey, itemId]);

    return status;
}
