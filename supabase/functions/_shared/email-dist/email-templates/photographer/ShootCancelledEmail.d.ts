import React from 'react';
import { type ShootEmailCommonProps } from './ShootEmailLayout.js';
export interface ShootCancelledEmailProps extends ShootEmailCommonProps {
    recipientName: string;
    shootDate: string;
    shootTime: string;
}
export default function ShootCancelledEmail(props: ShootCancelledEmailProps): React.JSX.Element;
//# sourceMappingURL=ShootCancelledEmail.d.ts.map