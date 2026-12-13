import { Router } from 'express';
import { listSets, createSet, updateSet, deleteSet } from '../controllers/cardSetController.js';

const router = Router();

router.get('/', listSets);
router.post('/', createSet);
router.patch('/:id', updateSet);
router.delete('/:id', deleteSet);

export default router;
