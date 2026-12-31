import { useMemo } from 'react';
import { useNavigate } from '@tanstack/react-router';
import { useTrips } from '../api/useTrips';
import { CollectionPage } from '../common/collection.page';

export const TripsLayout = () => {
    const navigate = useNavigate();
    const trips = useTrips();

    const collections = useMemo(
        () => trips
            .filter(trip => trip.items.length > 0)
            .map(({ tripId, name, items }) => ({ id: tripId, name, items })),
        [trips]
    );

    return (
        <CollectionPage
            title='Trips'
            collections={collections}
            dateSortLabel='Date'
            storagePrefix='trips'
            emptyMessage='No trips yet. They are found from the dates and places of your photos.'
            onOpen={tripId => navigate({ to: '/trip/$tripId', params: { tripId } })}
        />
    );
};
