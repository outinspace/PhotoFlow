import { Modal } from '../common/modal';
import { router } from '../routes';
import { clearStorageConfig } from '../storage/config';
import { clearCachedCatalog } from '../storage/catalog';
import { forgetPlaces } from '../common/tab.places';
import { queryClient } from '../app';

interface Props {
    isOpen: boolean;
    onCancel: () => void;
}

export const LogoutModal = ({ isOpen, onCancel }: Props) => {
    const logout = async () => {
        // The caches hold the library of whoever was connected, and they outlive
        // the credentials, so clearing them matters as much as clearing the keys.
        clearStorageConfig();
        await clearCachedCatalog();
        queryClient.clear();
        forgetPlaces();

        router.navigate({ to: '/connect' });
    };

    return (
        <Modal
            isOpen={isOpen}
            title='Log Out?'
            description='Your photos stay in your storage. To connect this device again you will need your storage keys, or another device to link from.'
            actions={[
                {
                    text: 'Cancel',
                    color: 'neutral',
                    onClick: onCancel
                },
                {
                    text: 'Log Out',
                    color: 'destructive',
                    onClick: logout
                }
            ]}
        />
    );
};
