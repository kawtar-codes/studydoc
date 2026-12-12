import { Router } from 'express';
import {
  listCards,
  cardStats,
  createCard,
  getCard,
  updateCard,
  deleteCard,
  reviewCard,
} from '../controllers/cardController.js';

const router = Router();

router.get('/', listCards);
router.get('/stats', cardStats); // before /:id, or "stats" would be read as an id
router.post('/', createCard);
router.get('/:id', getCard);
router.patch('/:id', updateCard);
router.delete('/:id', deleteCard);
router.post('/:id/review', reviewCard);

export default router;
