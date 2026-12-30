import { OnThisDay } from './on.this.day';
import { Years } from './years';
import { Trips } from './trips';
import { Albums } from './albums';

const MemoriesLayout = () => {
    return (
        <div className="flex flex-auto flex-col py-4">
            <OnThisDay />
            <Trips />
            <Albums />
            <Years />
        </div>
    );
};

export default MemoriesLayout;

