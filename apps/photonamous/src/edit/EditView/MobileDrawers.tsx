import { Drawer } from '@lopsy/ui/Drawer';
import { CardDots } from '../CardDots/CardDots';
import { EditMobileMenu } from '../EditMobileMenu/EditMobileMenu';
import { Filmstrip } from '../Filmstrip/Filmstrip';
import { EditPanel } from './EditPanel';
import { useEditSession, type MobileDrawerId } from './edit-context';
import styles from './EditView.module.css';

function drawerLabel(drawer: MobileDrawerId, sectionsLabel: string): string {
  switch (drawer) {
    case 'sections':
      return sectionsLabel;
    case 'filmstrip':
      return 'Filmstrip';
    case 'mask':
      return 'Mask';
    case 'spot':
      return 'Spot fixes';
    case 'edit':
      return 'Edit';
    default: {
      const never: never = drawer;
      return never;
    }
  }
}

/**
 * On a phone (app/mobile.ts) the left column, the panels and the filmstrip
 * are drawers opened from a menu along the bottom, one at a time; beside
 * the photo on a phone on its side, under it otherwise.
 */
export function MobileDrawers() {
  const { mobile, left, refs, isMobileLandscape, openFromStrip, props } = useEditSession();
  const { filmstrip } = props;
  const drawer = mobile.drawer;
  return (
    <>
      {drawer !== null && (
        <Drawer
          key={drawer}
          label={drawerLabel(drawer, left.label)}
          side={isMobileLandscape ? 'right' : 'bottom'}
          isModal={false}
          className={drawer === 'filmstrip' ? `${styles.drawer} ${styles.stripDrawer}` : styles.drawer}
          // Edit and Mask stay open through a press on the photo: a mask is dragged there, and Level and the white-balance picker are used there.
          closesOnOutsidePress={drawer === 'sections' || drawer === 'filmstrip'}
          anchor={refs.mobileMenu}
          onClose={mobile.close}
        >
          {drawer === 'sections' && (
            <div ref={refs.sectionCards} className={styles.cards}>
              {left.sections.map((section) => (
                <section key={section.id} className={styles.card} aria-label={section.title}>
                  <div className={styles.cardHead}>
                    <h2 className={styles.cardTitle}>{section.title}</h2>
                    {section.actions}
                  </div>
                  <div className={styles.cardBody}>{section.content}</div>
                </section>
              ))}
            </div>
          )}
          {drawer === 'filmstrip' && filmstrip && <Filmstrip items={filmstrip.items} currentId={filmstrip.currentId} onOpen={openFromStrip} thumbnails={filmstrip.thumbnails} />}
          {(drawer === 'edit' || drawer === 'mask' || drawer === 'spot') && <EditPanel />}
          {/* Under a row of cards: how many there are, and which is in view. A phone on its side has them in one column. */}
          {!isMobileLandscape && drawer !== 'filmstrip' && drawer !== 'spot' && (
            <CardDots
              scroller={drawer === 'sections' ? refs.sectionCards : refs.panel}
              label={drawer === 'sections' ? 'Presets, versions and history' : drawer === 'mask' ? 'Mask cards' : 'Edit sections'}
            />
          )}
        </Drawer>
      )}
      <EditMobileMenu ref={refs.mobileMenu} items={mobile.items} openId={drawer} onSelect={mobile.select} />
    </>
  );
}
